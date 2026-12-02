import { describe, expect, it } from "vitest";
import { describeThrown, normalizeMessage, titleOf } from "./captured-error";
import { applyStatusChange, statusAfterOccurrence } from "./error-status";
import { fingerprintOf, ownFrames } from "./fingerprint";

/** An error with a stack that looks like one thrown in our code at `lines`. */
function errorAt(message: string, frames: readonly string[], name = "Error"): Error {
  const error = new Error(message);
  error.name = name;
  error.stack = [`${name}: ${message}`, ...frames.map((frame) => `    at ${frame}`)].join("\n");
  return error;
}

const LEDGER_FRAMES = [
  "postEntry (/app/src/modules/wallet/domain/ledger.ts:41:11)",
  "async buySingle (/app/src/modules/store/application/buy-single.ts:88:5)",
  "async Object.run (/app/node_modules/drizzle-orm/pg-core/session.js:10:2)",
  "async action (/app/src/server/action.ts:60:20)",
];

describe("normalizeMessage", () => {
  it("replaces quoted text, ids and numbers", () => {
    expect(
      normalizeMessage(
        `deck 41 has no card "Sol Ring" (user 9f1c2e3d-0000-4000-8000-000000000001)`,
      ),
    ).toBe("deck # has no card ? (user <id>)");
    expect(normalizeMessage("token 3fa85f64c3ab12 expired")).toBe("token <id> expired");
  });
});

describe("describeThrown", () => {
  it("keeps a Postgres error's code and constraint, and none of its detail", () => {
    const pgError = Object.assign(new Error('duplicate key value violates "draft_seats_pkey"'), {
      code: "23505",
      constraint: "draft_seats_pkey",
      table: "draft_seats",
      detail: "Key (user_id)=(alice) already exists.",
    });
    const captured = describeThrown(pgError, "server");
    expect(captured.postgres).toEqual({
      code: "23505",
      constraint: "draft_seats_pkey",
      table: "draft_seats",
    });
    expect(JSON.stringify(captured)).not.toContain("alice");
  });

  it("ignores Node's system codes, rebuilds the stack's first line and follows causes", () => {
    const inner = Object.assign(new Error("connect ECONNREFUSED 10.0.0.5:5432"), {
      code: "ECONNREFUSED",
    });
    const outer = errorAt("sync run 12 failed", LEDGER_FRAMES);
    (outer as { cause?: unknown }).cause = inner;
    const captured = describeThrown(outer, "worker");
    expect(captured.postgres).toBeNull();
    expect(captured.stack?.split("\n")[0]).toBe("Error: sync run # failed");
    expect(captured.causes).toEqual([{ name: "Error", message: "connect ECONNREFUSED #:#" }]);
  });

  it("handles a thrown string and a circular cause", () => {
    expect(titleOf(describeThrown("boom", "server"))).toBe("string: boom");
    const circular = new Error("loop") as Error & { cause?: unknown };
    circular.cause = circular;
    expect(describeThrown(circular, "server").causes).toEqual([]);
  });
});

describe("fingerprintOf", () => {
  it("uses our own top three frames, not dependencies' frames or line numbers", () => {
    expect(ownFrames(errorAt("x", LEDGER_FRAMES).stack ?? null)).toEqual([
      "src/modules/wallet/domain/ledger.ts#postEntry",
      "src/modules/store/application/buy-single.ts#buySingle",
      "src/server/action.ts#action",
    ]);
  });

  it("groups the same error from different ids and shifted lines", () => {
    const first = describeThrown(errorAt("deck 41 not found", LEDGER_FRAMES), "server");
    const shifted = LEDGER_FRAMES.map((frame) => frame.replace(/:\d+:\d+/, ":99:1"));
    const second = describeThrown(errorAt("deck 7 not found", shifted), "server");
    expect(fingerprintOf(first, "action:a")).toBe(fingerprintOf(second, "action:b"));
  });

  it("splits errors with a different constraint or type", () => {
    const withConstraint = (constraint: string) =>
      describeThrown(
        Object.assign(errorAt("duplicate", LEDGER_FRAMES), { code: "23505", constraint }),
        "server",
      );
    expect(fingerprintOf(withConstraint("a_pkey"), "x")).not.toBe(
      fingerprintOf(withConstraint("b_pkey"), "x"),
    );
    const typeError = describeThrown(errorAt("x", LEDGER_FRAMES, "TypeError"), "server");
    const rangeError = describeThrown(errorAt("x", LEDGER_FRAMES, "RangeError"), "server");
    expect(fingerprintOf(typeError, "x")).not.toBe(fingerprintOf(rangeError, "x"));
  });

  it("falls back to the message and operation when the stack has none of our frames", () => {
    const bundled = ["a (/app/.next/server/chunks/ssr/123.js:1:2)"];
    const captured = describeThrown(errorAt("boom 4", bundled), "server");
    expect(fingerprintOf(captured, "page:/decks/[id]")).toBe(
      fingerprintOf(describeThrown(errorAt("boom 5", bundled), "server"), "page:/decks/[id]"),
    );
    expect(fingerprintOf(captured, "page:/decks/[id]")).not.toBe(
      fingerprintOf(captured, "page:/store"),
    );
  });
});

describe("error status", () => {
  it("reopens a resolved group only in a later build", () => {
    const resolved = { kind: "resolved", inBuild: "abc1234" } as const;
    expect(statusAfterOccurrence(resolved, "abc1234")).toEqual({
      status: resolved,
      cameBack: false,
    });
    expect(statusAfterOccurrence(resolved, "def5678")).toEqual({
      status: { kind: "open" },
      cameBack: true,
    });
    const ignored = { kind: "ignored", reason: "a bot" } as const;
    expect(statusAfterOccurrence(ignored, "def5678").cameBack).toBe(false);
  });

  it("needs a reason to ignore", () => {
    expect(applyStatusChange({ kind: "ignore", reason: "  " }, "b")).toEqual({
      ok: false,
      error: { kind: "ReasonRequired" },
    });
    expect(applyStatusChange({ kind: "resolve" }, "b")).toEqual({
      ok: true,
      value: { kind: "resolved", inBuild: "b" },
    });
  });
});
