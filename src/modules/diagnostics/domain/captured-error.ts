// A thrown value, made safe to store (design doc 78, §3 and invariant 4). Whatever was thrown (an
// Error, a Postgres error carrying its whole client, a string) becomes a small plain object whose
// message has its ids, numbers and quoted values replaced, so a player's data never reaches the
// diagnostics tables and "the same error for two different decks" reads the same.

/** Where an error happened. Browser errors arrive in step 4. */
export type ErrorSource = "server" | "worker" | "browser";

/** One link in `error.cause`, normalized like the message. */
export type ErrorCause = Readonly<{ name: string; message: string }>;

/** What Postgres says about a failed statement: its SQLSTATE code and which constraint or table. */
export type PostgresDetails = Readonly<{
  code: string;
  constraint: string | null;
  table: string | null;
}>;

export type CapturedError = Readonly<{
  source: ErrorSource;
  /** "TypeError", "DatabaseError", "RangeError". */
  name: string;
  /** Normalized: `deck 41 not found` becomes `deck # not found`. */
  message: string;
  /** The stack's frames, under a first line rebuilt from the normalized message. */
  stack: string | null;
  causes: readonly ErrorCause[];
  postgres: PostgresDetails | null;
  /** Next.js's id for a server error: the reference the error page shows the player. */
  digest: string | null;
}>;

const MAX_MESSAGE_LENGTH = 500;
const MAX_STACK_LENGTH = 16_000;
const MAX_CAUSES = 3;
// Postgres SQLSTATE codes are five characters, digits and capitals ("23505", "40P01").
const SQLSTATE = /^[0-9A-Z]{5}$/;

/**
 * Replace the parts of a message that change between occurrences with placeholders: quoted text
 * becomes `?`, UUIDs and long hex ids become `<id>`, numbers become `#`.
 */
export function normalizeMessage(message: string): string {
  return message
    .replace(/"[^"]*"|'[^']*'|`[^`]*`/g, "?")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<id>")
    .replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{12,}\b/gi, "<id>")
    .replace(/\d+(?:\.\d+)*/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);
}

function textField(value: object, field: string): string | null {
  const fieldValue = (value as Record<string, unknown>)[field];
  return typeof fieldValue === "string" && fieldValue.length > 0 ? fieldValue : null;
}

function nameOf(thrown: unknown): string {
  if (typeof thrown !== "object" || thrown === null) return typeof thrown;
  if (thrown instanceof Error) return thrown.name;
  return textField(thrown, "name") ?? "NonErrorObject";
}

function rawMessageOf(thrown: unknown): string {
  if (typeof thrown !== "object" || thrown === null) return String(thrown);
  return textField(thrown, "message") ?? "";
}

/**
 * The stack without its first line(s), which repeat the raw message (with its values), under a
 * header made from the normalized one.
 */
function safeStack(thrown: unknown, header: string): string | null {
  if (typeof thrown !== "object" || thrown === null) return null;
  const stack = textField(thrown, "stack");
  if (stack === null) return null;
  const frames = stack.split("\n").filter((line) => /^\s+at /.test(line));
  return [header, ...frames].join("\n").slice(0, MAX_STACK_LENGTH);
}

function causesOf(thrown: unknown): ErrorCause[] {
  const causes: ErrorCause[] = [];
  const seen = new Set<unknown>([thrown]);
  let current =
    typeof thrown === "object" && thrown !== null
      ? (thrown as { cause?: unknown }).cause
      : undefined;
  while (current !== undefined && !seen.has(current) && causes.length < MAX_CAUSES) {
    seen.add(current);
    causes.push({ name: nameOf(current), message: normalizeMessage(rawMessageOf(current)) });
    current =
      typeof current === "object" && current !== null
        ? (current as { cause?: unknown }).cause
        : undefined;
  }
  return causes;
}

function postgresDetailsOf(thrown: unknown): PostgresDetails | null {
  if (typeof thrown !== "object" || thrown === null) return null;
  const code = textField(thrown, "code");
  // Node system errors have codes too ("ECONNREFUSED"); only SQLSTATE codes are Postgres's.
  if (code === null || !SQLSTATE.test(code)) return null;
  return { code, constraint: textField(thrown, "constraint"), table: textField(thrown, "table") };
}

/** Whatever was thrown, as a `CapturedError`. */
export function describeThrown(thrown: unknown, source: ErrorSource): CapturedError {
  const name = nameOf(thrown);
  const message = normalizeMessage(rawMessageOf(thrown));
  const digest = typeof thrown === "object" && thrown !== null ? textField(thrown, "digest") : null;
  return {
    source,
    name,
    message,
    stack: safeStack(thrown, `${name}: ${message}`),
    causes: causesOf(thrown),
    postgres: postgresDetailsOf(thrown),
    digest,
  };
}

/** The line a list shows for a group: `RangeError: ledger entry size must be positive`. */
export function titleOf(captured: CapturedError): string {
  return captured.message.length > 0 ? `${captured.name}: ${captured.message}` : captured.name;
}
