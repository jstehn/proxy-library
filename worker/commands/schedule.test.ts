import { describe, expect, it, vi } from "vitest";
import type { WorkerContainer } from "../container";
import { schedule } from "./schedule";

/** Just enough of the worker's container for the two loops in `schedule`. */
function fakeContainer(overrides: {
  queueNightlyIfDue: () => Promise<boolean>;
  runTimers: () => Promise<{ drafts: number; autoPicks: number; extensions: number }>;
  capture?: (thrown: unknown, context: { label: string }) => void;
}): WorkerContainer {
  return {
    clock: { now: () => new Date("2026-12-02T10:00:00Z") },
    errorRecorder: { capture: overrides.capture ?? (() => undefined), flush: async () => {} },
    manageErrors: { pruneErrors: async () => 0 },
    catalog: {
      recoverInterruptedRuns: async () => 0,
      queueNightlyIfDue: overrides.queueNightlyIfDue,
      runNextQueuedSync: async () => null,
      syncComprehensiveRules: async () => ({ skipped: true }),
    },
    store: { valueProductsIfStale: async () => null },
    drafts: { runTimers: overrides.runTimers },
  } as unknown as WorkerContainer;
}

describe("schedule", () => {
  it("fails, so the worker exits and is restarted, when the sync loop fails", async () => {
    // Before design doc 78 the draft loop kept the process alive on a closed database pool.
    const runTimers = vi.fn(async () => ({ drafts: 0, autoPicks: 0, extensions: 0 }));
    const container = fakeContainer({
      queueNightlyIfDue: async () => {
        throw new Error("Cannot use a pool after calling end on the pool");
      },
      runTimers,
    });
    await expect(schedule(container)).rejects.toThrow("Cannot use a pool");
  });

  it("keeps the draft loop going when one round of timers fails", async () => {
    let rounds = 0;
    const captured: string[] = [];
    let stop: () => void = () => undefined;
    const stopped = new Promise<void>((resolve) => {
      stop = resolve;
    });
    const container = fakeContainer({
      // Hold the sync loop until the test is done, then fail it to end `schedule`.
      queueNightlyIfDue: async () => {
        await stopped;
        throw new Error("test over");
      },
      runTimers: async () => {
        rounds += 1;
        stop();
        throw new Error("one bad draft");
      },
      capture: (_thrown, context) => captured.push(context.label),
    });
    await expect(schedule(container)).rejects.toThrow("test over");
    expect(rounds).toBe(1);
    // Each failure is stored as an error group, labelled with its job.
    expect(captured).toEqual(["job:draft-timers", "job:sync"]);
  });
});
