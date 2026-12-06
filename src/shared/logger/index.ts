// The logger (design doc 78): a thin wrapper over pino. Every line is one JSON object in
// production and one readable line in development, and carries the operation it belongs to
// (which page, action or job, which request, which player) without the caller passing it.
//
//   const logger = createLogger("drafts.timers");
//   logger.error("auto-pick failed", { draftId: 41, seat: 3, error });
//
// Composition roots call `configureLogging` once, from config (this file never reads
// process.env). Until then lines are JSON at `info`, so nothing is lost at start-up.
import { AsyncLocalStorage } from "node:async_hooks";
import pino from "pino";
import pinoPretty from "pino-pretty";
import type { ErrorLogFields, LogFields, Logger, LogLevel } from "@/shared/kernel";
import { serializeError } from "./serialize-error";

export type LogSettings = Readonly<{
  level: LogLevel | "silent";
  output: "json" | "pretty";
  /** Tests pass a writable to read the lines; everything else writes to stdout. */
  destination?: { write(line: string): void };
}>;

// Words in a field's name that keep its value off a log line (invariant 4). Whole words, so
// `accessToken` and `api_key` are hidden but `inputTokens` (a count) is not.
const SECRET_WORDS = new Set([
  "pass",
  "password",
  "passwd",
  "secret",
  "token",
  "authorization",
  "authorisation",
  "cookie",
  "cookies",
  "email",
  "apikey",
]);
const MAX_FIELD_LENGTH = 500;

/** `accessToken`, `api_key`, `e-mail` → `["access", "token"]`, `["api", "key"]`, `["e", "mail"]`. */
function wordsOf(field: string): string[] {
  return field
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 0);
}

function isSecretField(field: string): boolean {
  const words = wordsOf(field);
  return words.some(
    (word, index) =>
      SECRET_WORDS.has(word) ||
      (word === "api" && words[index + 1] === "key") ||
      (word === "e" && words[index + 1] === "mail"),
  );
}

type LoggingState = {
  root: pino.Logger;
  contextStorage: AsyncLocalStorage<LogFields>;
  contextSource: (() => LogFields | undefined) | null;
};

declare global {
  // Next bundles this file once per route and layer; without one shared state, a
  // `configureLogging` or a context reached only the copy that ran it.
  var __tcgLogging: LoggingState | undefined;
}

function currentContext(): LogFields {
  return { ...state.contextSource?.(), ...state.contextStorage.getStore() };
}

function buildRoot(settings: LogSettings): pino.Logger {
  const pretty = settings.output === "pretty";
  const options: pino.LoggerOptions = {
    level: settings.level,
    messageKey: "message",
    // The operation's fields (request, player, page) join every line; the caller's win.
    mixin: currentContext,
    // No pid or hostname: one process per container, and the journal records both anyway.
    base: undefined,
    // pino-pretty reads pino's own numeric levels and times; JSON lines get readable ones.
    ...(pretty
      ? {}
      : {
          timestamp: pino.stdTimeFunctions.isoTime,
          formatters: { level: (label: string) => ({ level: label }) },
        }),
  };
  const destination =
    settings.destination ??
    (pretty
      ? pinoPretty({
          sync: true,
          // Fields on the message's line, so a timing line is one line; an error's stack still
          // prints below it.
          singleLine: true,
          messageKey: "message",
          translateTime: "SYS:HH:MM:ss",
          ignore: "scope",
          messageFormat: (line, messageKey) => `${String(line.scope)}  ${String(line[messageKey])}`,
          errorLikeObjectKeys: ["error"],
        })
      : pino.destination({ sync: true }));
  return pino(options, destination);
}

const state: LoggingState = (globalThis.__tcgLogging ??= {
  root: buildRoot({ level: "info", output: "json" }),
  contextStorage: new AsyncLocalStorage<LogFields>(),
  contextSource: null,
});

/** Set the level and format for every logger, made already or later. */
export function configureLogging(settings: LogSettings): void {
  state.root = buildRoot(settings);
}

/**
 * Where the current operation's fields come from. `src/server/observability.ts` registers its
 * metric store here, so pages, actions and tool calls label their lines without extra wiring.
 */
export function setLogContextSource(source: (() => LogFields | undefined) | null): void {
  state.contextSource = source;
}

/** Run work whose log lines all carry `fields` (a worker job: `{ job: "sync" }`). */
export function runWithLogContext<Result>(
  fields: LogFields,
  work: () => Promise<Result>,
): Promise<Result> {
  return state.contextStorage.run({ ...state.contextStorage.getStore(), ...fields }, work);
}

/** A flat, safe value for a log line: secrets hidden, objects summarized, long text cut. */
function safeValue(field: string, value: unknown): unknown {
  // A thrown value under any name (`error`, `cause`, `reason`): name, message and stack, not "{}".
  if (field === "error" || value instanceof Error) return serializeError(value);
  // true/false gives nothing away, so `mustChangePassword: true` stays readable.
  if (value === null || value === undefined || typeof value === "boolean") return value;
  if (isSecretField(field)) return "[redacted]";
  if (typeof value === "number") return value;
  return textOf(value).slice(0, MAX_FIELD_LENGTH);
}

/** Any value as text. Never throws: logging must not replace the error being logged. */
function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "bigint") return value.toString();
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    // Something that refers to itself, or holds a bigint.
    return "[unserializable]";
  }
}

function safeFields(fields: ErrorLogFields | undefined): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(fields ?? {})) {
    safe[field] = safeValue(field, value);
  }
  return safe;
}

/** A logger for one part of the system: `scope` is a dotted name like `catalog.sync`. */
export function createLogger(scope: string, bound: LogFields = {}): Logger {
  const safeBound = safeFields(bound);
  function write(level: LogLevel, message: string, fields: ErrorLogFields | undefined) {
    // `root` is looked up on every line, so `configureLogging` reaches loggers made before it
    // ran. A line below the level costs nothing: its fields aren't even looked at.
    const { root } = state;
    if (!root.isLevelEnabled(level)) return;
    root[level]({ scope, ...safeBound, ...safeFields(fields) }, message);
  }
  return {
    debug: (message, fields) => write("debug", message, fields),
    info: (message, fields) => write("info", message, fields),
    warn: (message, fields) => write("warn", message, fields),
    error: (message, fields) => write("error", message, fields),
    with: (fields) => createLogger(scope, { ...bound, ...fields }),
  };
}
