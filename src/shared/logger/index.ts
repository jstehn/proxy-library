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

// Field names whose values never reach a log line (invariant 4).
const SECRET_FIELD = /pass(word)?|secret|token|authori[sz]ation|cookie|e-?mail|api[-_]?key/i;
const MAX_FIELD_LENGTH = 500;

const contextStorage = new AsyncLocalStorage<LogFields>();
let contextSource: (() => LogFields | undefined) | null = null;

function currentContext(): LogFields {
  return { ...contextSource?.(), ...contextStorage.getStore() };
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

let root = buildRoot({ level: "info", output: "json" });

/** Set the level and format for every logger, made already or later. */
export function configureLogging(settings: LogSettings): void {
  root = buildRoot(settings);
}

/**
 * Where the current operation's fields come from. `src/server/observability.ts` registers its
 * metric store here, so pages, actions and tool calls label their lines without extra wiring.
 */
export function setLogContextSource(source: (() => LogFields | undefined) | null): void {
  contextSource = source;
}

/** Run work whose log lines all carry `fields` (a worker job: `{ job: "sync" }`). */
export function runWithLogContext<Result>(
  fields: LogFields,
  work: () => Promise<Result>,
): Promise<Result> {
  return contextStorage.run({ ...contextStorage.getStore(), ...fields }, work);
}

/** A flat, safe value for a log line: secrets hidden, objects summarized, long text cut. */
function safeValue(field: string, value: unknown): unknown {
  if (field === "error") return serializeError(value);
  if (SECRET_FIELD.test(field)) return "[redacted]";
  if (value === null || value === undefined || typeof value === "number") return value;
  if (typeof value === "boolean") return value;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text === undefined ? String(value) : text.slice(0, MAX_FIELD_LENGTH);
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
  function write(level: LogLevel, message: string, fields: ErrorLogFields | undefined) {
    // Looked up on every line, so `configureLogging` reaches loggers made before it ran.
    root[level]({ scope, ...safeFields(bound), ...safeFields(fields) }, message);
  }
  return {
    debug: (message, fields) => write("debug", message, fields),
    info: (message, fields) => write("info", message, fields),
    warn: (message, fields) => write("warn", message, fields),
    error: (message, fields) => write("error", message, fields),
    with: (fields) => createLogger(scope, { ...bound, ...fields }),
  };
}
