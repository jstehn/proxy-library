// Turns whatever was thrown into a small, safe object for a log line (design doc 78, invariant 4).
// A `pg` error carries its whole client, pool and socket; printing it buried the one line that
// mattered under sixty. Only the fields below ever reach the log.

/** A thrown value as it appears in a log line. */
export type SerializedError = {
  name: string;
  message: string;
  stack?: string;
  /** Node system errors (`ECONNREFUSED`, `EAI_AGAIN`) and Postgres SQLSTATE codes (`23505`). */
  code?: string;
  /** Postgres says which constraint, table or column. */
  constraint?: string;
  table?: string;
  column?: string;
  /** Next.js gives every server error an id; the error page shows it to the player. */
  digest?: string;
  cause?: SerializedError;
  /** The first few errors inside an `AggregateError` (`Promise.any`, failed connections). */
  errors?: SerializedError[];
};

const MAX_STACK_LENGTH = 8_000;
const MAX_MESSAGE_LENGTH = 2_000;
const MAX_CAUSE_DEPTH = 3;
const MAX_INNER_ERRORS = 3;
// Never Postgres's `detail`: it holds the row's values ("Key (email)=(…) already exists").
const TEXT_FIELDS = ["code", "constraint", "table", "column", "digest"] as const;

function textField(value: object, field: string): string | undefined {
  const fieldValue = (value as Record<string, unknown>)[field];
  return typeof fieldValue === "string" && fieldValue.length > 0 ? fieldValue : undefined;
}

export function serializeError(thrown: unknown, depth = 0): SerializedError {
  if (typeof thrown !== "object" || thrown === null) {
    return { name: typeof thrown, message: String(thrown).slice(0, MAX_MESSAGE_LENGTH) };
  }
  const name =
    thrown instanceof Error ? thrown.name : (textField(thrown, "name") ?? "NonErrorObject");
  const message = textField(thrown, "message") ?? "";
  const serialized: SerializedError = { name, message: message.slice(0, MAX_MESSAGE_LENGTH) };
  const stack = textField(thrown, "stack");
  if (stack !== undefined) serialized.stack = stack.slice(0, MAX_STACK_LENGTH);
  for (const field of TEXT_FIELDS) {
    const value = textField(thrown, field);
    if (value !== undefined) serialized[field] = value;
  }
  if (depth < MAX_CAUSE_DEPTH) {
    const cause = (thrown as { cause?: unknown }).cause;
    if (cause !== undefined && cause !== thrown) {
      serialized.cause = serializeError(cause, depth + 1);
    }
    const inner = (thrown as { errors?: unknown }).errors;
    if (Array.isArray(inner) && inner.length > 0) {
      serialized.errors = inner
        .slice(0, MAX_INNER_ERRORS)
        .map((error: unknown) => serializeError(error, depth + 1));
    }
  }
  return serialized;
}
