const TRANSIENT_NODE_CODES = new Set([
  "ENOTFOUND",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EPIPE",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
]);

const TRANSIENT_PG_CODES = new Set([
  "57P01", // admin_shutdown
  "57P02", // crash_shutdown
  "57P03", // cannot_connect_now (starting up / shutting down)
  "08000", // connection_exception
  "08003", // connection_does_not_exist
  "08006", // connection_failure
]);

/**
 * True when an error (or its `.cause` chain, e.g. Drizzle wrapping `pg`) looks like Postgres
 * restarting or briefly unreachable during a host reboot rather than an application defect.
 */
export function isTransientDatabaseError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current !== null && current !== undefined; depth += 1) {
    if (typeof current === "object") {
      const code = "code" in current ? current.code : undefined;
      if (
        typeof code === "string" &&
        (TRANSIENT_NODE_CODES.has(code) || TRANSIENT_PG_CODES.has(code))
      ) {
        return true;
      }
      const message = "message" in current ? current.message : undefined;
      if (typeof message === "string" && message.includes("Connection terminated unexpectedly")) {
        return true;
      }
      current = "cause" in current ? current.cause : undefined;
    } else {
      break;
    }
  }
  return false;
}
