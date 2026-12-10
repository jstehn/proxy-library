import { describe, expect, it } from "vitest";
import type { UnitOfWork } from "@/shared/kernel";
import { fixedClock, recordingLogger } from "@/shared/kernel/testing";
import { classifyReturnedOutcome } from "../domain/operation-outcome";
import { makeOperationRecorder } from "./operation-recorder";
import type { DiagnosticsServices, OperationEventRecord } from "./ports";

describe("classifyReturnedOutcome", () => {
  it("classifies Result error kinds as failed and everything else as ok", () => {
    expect(classifyReturnedOutcome({ ok: false, error: { kind: "InsufficientFunds" } })).toEqual({
      kind: "failed",
      errorKind: "InsufficientFunds",
    });
    expect(classifyReturnedOutcome({ ok: false, error: "Not enough copies" })).toEqual({
      kind: "failed",
      errorKind: "ActionError",
    });
    expect(classifyReturnedOutcome({ ok: true, value: 42 })).toEqual({ kind: "ok" });
    expect(classifyReturnedOutcome(undefined)).toEqual({ kind: "ok" });
    expect(classifyReturnedOutcome("redirected")).toEqual({ kind: "ok" });
  });
});

describe("makeOperationRecorder", () => {
  it("batches operations and flushes them through the diagnostics unit of work", async () => {
    const stored: OperationEventRecord[] = [];
    const unitOfWork: UnitOfWork<DiagnosticsServices> = {
      async run(work) {
        return work({
          errorGroups: {} as DiagnosticsServices["errorGroups"],
          operationEvents: {
            async insertBatch(events) {
              stored.push(...events);
            },
            async pruneBefore() {
              return 0;
            },
          },
        });
      },
    };
    const logger = recordingLogger();
    const recorder = makeOperationRecorder({
      unitOfWork,
      clock: fixedClock("2026-12-10T12:00:00Z"),
      logger,
      build: "abc1234",
      flushEveryMs: 60_000,
    });

    recorder.record({
      requestId: "req-1",
      userId: "jack",
      kind: "action",
      label: "action:buySingle",
      outcome: { kind: "failed", errorKind: "InsufficientFunds" },
      wallMs: 42.37,
      sqlCount: 4,
    });
    expect(stored).toHaveLength(0);

    await recorder.flush();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      requestId: "req-1",
      userId: "jack",
      kind: "action",
      label: "action:buySingle",
      outcome: { kind: "failed", errorKind: "InsufficientFunds" },
      wallMs: 42.4,
      sqlCount: 4,
      build: "abc1234",
    });
  });

  it("logs and drops the batch when storage fails instead of throwing", async () => {
    const unitOfWork: UnitOfWork<DiagnosticsServices> = {
      async run() {
        throw new Error("db down");
      },
    };
    const logger = recordingLogger();
    const recorder = makeOperationRecorder({
      unitOfWork,
      clock: fixedClock("2026-12-10T12:00:00Z"),
      logger,
      build: "abc1234",
      flushEveryMs: 60_000,
    });

    recorder.record({
      requestId: null,
      userId: null,
      kind: "job",
      label: "job:sync",
      outcome: { kind: "ok" },
      wallMs: 120,
      sqlCount: 0,
    });
    await expect(recorder.flush()).resolves.toBeUndefined();
    expect(logger.lines.some((entry) => entry.message === "could not store operation events")).toBe(
      true,
    );
  });
});
