import { afterEach, describe, expect, it } from "vitest";
import { configureLogging, createLogger, runWithLogContext, setLogContextSource } from "./index";
import { serializeError } from "./serialize-error";

/** Configure JSON logging into an array and return the parsed lines. */
function captureLines(level: "debug" | "info" | "warn" | "error" = "debug") {
  const lines: Record<string, unknown>[] = [];
  configureLogging({
    level,
    output: "json",
    destination: { write: (line) => lines.push(JSON.parse(line) as Record<string, unknown>) },
  });
  return lines;
}

afterEach(() => {
  setLogContextSource(null);
  configureLogging({ level: "silent", output: "json" });
});

describe("createLogger", () => {
  it("writes one JSON object per line with time, level, scope and message", () => {
    const lines = captureLines();
    createLogger("drafts.timers").info("auto-picked", { draftId: 41, seat: 3 });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: "info",
      scope: "drafts.timers",
      message: "auto-picked",
      draftId: 41,
      seat: 3,
    });
    expect(new Date(String(lines[0]?.time)).toISOString()).toBe(lines[0]?.time);
    expect(lines[0]).not.toHaveProperty("pid");
  });

  it("drops lines below the configured level", () => {
    const lines = captureLines("warn");
    const logger = createLogger("test");
    logger.debug("quiet");
    logger.info("quiet");
    logger.warn("loud");
    expect(lines.map((line) => line.message)).toEqual(["loud"]);
  });

  it("reaches loggers made before configureLogging ran", () => {
    const logger = createLogger("early");
    const lines = captureLines();
    logger.info("after");
    expect(lines).toHaveLength(1);
  });

  it("hides secret fields and cuts long values", () => {
    const lines = captureLines();
    createLogger("auth").warn("sign-in failed", {
      password: "hunter2",
      apiKey: "pl_123",
      email: "someone@example.com",
      note: "x".repeat(2_000),
    });
    expect(lines[0]).toMatchObject({
      password: "[redacted]",
      apiKey: "[redacted]",
      email: "[redacted]",
    });
    expect(String(lines[0]?.note)).toHaveLength(500);
  });

  it("hides whole secret words only, and never booleans", () => {
    const lines = captureLines();
    createLogger("auth").info("checked", {
      accessToken: "pl_abc",
      api_key: "k",
      "e-mail": "someone@example.com",
      inputTokens: 1234,
      mustChangePassword: true,
    });
    expect(lines[0]).toMatchObject({
      accessToken: "[redacted]",
      api_key: "[redacted]",
      "e-mail": "[redacted]",
      inputTokens: 1234,
      mustChangePassword: true,
    });
  });

  it("never throws, whatever the fields hold", () => {
    const lines = captureLines();
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const logger = createLogger("test");
    expect(() => logger.warn("odd values", { count: BigInt(10), thing: cyclic })).not.toThrow();
    expect(lines[0]).toMatchObject({ count: "10", thing: "[unserializable]" });
  });

  it("writes an error under any field name as name, message and stack", () => {
    const lines = captureLines();
    createLogger("test").warn("refused", { reason: new TypeError("boom") });
    expect(lines[0]?.reason).toMatchObject({ name: "TypeError", message: "boom" });
  });

  it("doesn't look at the fields of a line below the level", () => {
    captureLines("info");
    let looked = 0;
    const watched = {
      toJSON() {
        looked += 1;
        return "x";
      },
    };
    createLogger("test").debug("quiet", { watched } as never);
    expect(looked).toBe(0);
  });

  it("carries the fields of `.with(...)`", () => {
    const lines = captureLines();
    createLogger("drafts.timers").with({ draftId: 7 }).error("failed", { seat: 2 });
    expect(lines[0]).toMatchObject({ draftId: 7, seat: 2, level: "error" });
  });
});

describe("log context", () => {
  it("adds the operation's fields to every line, through awaits", async () => {
    const lines = captureLines();
    const logger = createLogger("worker");
    await runWithLogContext({ job: "sync" }, async () => {
      await Promise.resolve();
      logger.info("started");
      await Promise.all([Promise.resolve().then(() => logger.info("inside"))]);
    });
    logger.info("outside");
    expect(lines.map((line) => line.job)).toEqual(["sync", "sync", undefined]);
  });

  it("reads the registered source (the request's metric store)", () => {
    const lines = captureLines();
    setLogContextSource(() => ({ operation: "action:buySingle", userId: "alice" }));
    createLogger("store").info("bought");
    expect(lines[0]).toMatchObject({ operation: "action:buySingle", userId: "alice" });
  });

  it("lets the caller's fields win over the context", () => {
    const lines = captureLines();
    setLogContextSource(() => ({ userId: "alice" }));
    createLogger("trades").info("accepted", { userId: "bob" });
    expect(lines[0]?.userId).toBe("bob");
  });
});

describe("serializeError", () => {
  it("keeps a Postgres error's code, table and constraint, and none of its client or values", () => {
    const pgError = Object.assign(new Error("duplicate key value violates unique constraint"), {
      name: "DatabaseError",
      code: "23505",
      table: "draft_seats",
      constraint: "draft_seats_one_active_idx",
      detail: "Key (user_id)=(alice) already exists.",
      client: { _types: {}, connection: { stream: {} } },
      severity: "ERROR",
    });
    const serialized = serializeError(pgError);
    expect(serialized).toMatchObject({
      name: "DatabaseError",
      code: "23505",
      table: "draft_seats",
      constraint: "draft_seats_one_active_idx",
    });
    expect(Object.keys(serialized)).not.toContain("client");
    expect(Object.keys(serialized)).not.toContain("severity");
    expect(Object.keys(serialized)).not.toContain("detail");
  });

  it("follows the cause chain three levels deep", () => {
    const deepest = new Error("4");
    const chain = new Error("1", {
      cause: new Error("2", { cause: new Error("3", { cause: deepest }) }),
    });
    const serialized = serializeError(chain);
    expect(serialized.cause?.cause?.cause?.message).toBe("4");
    expect(serialized.cause?.cause?.cause?.cause).toBeUndefined();
  });

  it("handles thrown strings, objects without a message and circular causes", () => {
    expect(serializeError("boom")).toEqual({ name: "string", message: "boom" });
    expect(serializeError({ weird: true }).name).toBe("NonErrorObject");
    const circular = new Error("loop") as Error & { cause?: unknown };
    circular.cause = circular;
    expect(serializeError(circular).cause).toBeUndefined();
  });

  it("writes the error under `error` in a log line", () => {
    const lines = captureLines();
    createLogger("db").error("query failed", { error: new RangeError("negative") });
    expect(lines[0]?.error).toMatchObject({ name: "RangeError", message: "negative" });
  });
});
