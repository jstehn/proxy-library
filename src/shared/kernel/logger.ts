/**
 * Port for writing log lines (design doc 78). Code that logs receives a Logger, like a Clock,
 * so tests can read what was logged. Real implementation: `createLogger` (shared/logger, pino).
 * Fake: `recordingLogger` (shared/kernel/testing).
 *
 * A log line is data, not a sentence with values glued in: the message stays the same every
 * time ("draft timer failed") and what changes goes in the fields (`{ draftId: 41 }`), so lines
 * can be grouped and searched.
 */
export type LogLevel = "debug" | "info" | "warn" | "error";

/** Flat values only: a log line is one JSON object, and nested objects hide what matters. */
export type LogFields = Readonly<Record<string, string | number | boolean | null | undefined>>;

/**
 * Fields for a warning or error: flat values as above, plus the thrown value itself under
 * `error` (any value: whatever was caught). The logger turns it into name, message and stack.
 */
export type ErrorLogFields = LogFields | Readonly<Record<string, unknown> & { error?: unknown }>;

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: ErrorLogFields): void;
  error(message: string, fields?: ErrorLogFields): void;
  /** A logger whose lines also carry these fields, e.g. `logger.with({ draftId })` in a loop. */
  with(fields: LogFields): Logger;
}
