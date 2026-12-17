import { describe, expect, it, vi } from "vitest";
import type { WorkerContainer } from "../container";
import { isTransientDatabaseError, runSchedule, schedule } from "./schedule";

/** Just enough of the worker's container for the two loops in `schedule`. */
function fakeContainer(overrides: {
  recoverInterruptedRuns?: () => Promise<number>;
  queueNightlyIfDue: () => Promise<boolean>;
  queueSync?: (kind: "full" | "prices") => Promise<boolean>;
  runNextQueuedSync?: () => Promise<{
    run: { id: number; kind: "full" | "prices" };
    status: "succeeded" | "failed";
    summary: null;
  } | null>;
  warmCardImages?: (options?: {
    limit?: number;
    isStopping?: () => boolean;
  }) => Promise<{ checked: number; downloaded: number; skipped: number; failed: number }>;
  prunePriceSnapshots?: () => Promise<number>;
  expireStaleTrades?: () => Promise<number>;
  sendWishlistPriceAlerts?: () => Promise<{ alerted: number; cleared: number; failed: number }>;
  runTimers: () => Promise<{ drafts: number; autoPicks: number; extensions: number }>;
  capture?: (thrown: unknown, context: { label: string }) => void;
  recordOperation?: (event: { label: string; outcome: { kind: string } }) => void;
  now?: () => Date;
  warmImagesEnabled?: boolean;
}): WorkerContainer {
  return {
    config: { warmImagesEnabled: overrides.warmImagesEnabled ?? true },
    clock: { now: overrides.now ?? (() => new Date("2026-12-02T10:00:00Z")) },
    errorRecorder: { capture: overrides.capture ?? (() => undefined), flush: async () => {} },
    operationRecorder: {
      record: overrides.recordOperation ?? (() => undefined),
      flush: async () => {},
    },
    manageErrors: { pruneErrors: async () => 0 },
    catalog: {
      recoverInterruptedRuns: overrides.recoverInterruptedRuns ?? (async () => 0),
      queueNightlyIfDue: overrides.queueNightlyIfDue,
      queueSync: overrides.queueSync ?? (async () => false),
      runNextQueuedSync: overrides.runNextQueuedSync ?? (async () => null),
      syncComprehensiveRules: async () => ({ skipped: true }),
      warmCardImages:
        overrides.warmCardImages ??
        (async () => ({ checked: 0, downloaded: 0, skipped: 0, failed: 0 })),
      prunePriceSnapshots: overrides.prunePriceSnapshots ?? (async () => 0),
    },
    store: { valueProductsIfStale: async () => null },
    trades: { expireStaleTrades: overrides.expireStaleTrades ?? (async () => 0) },
    notifications: {
      sendWishlistPriceAlerts:
        overrides.sendWishlistPriceAlerts ?? (async () => ({ alerted: 0, cleared: 0, failed: 0 })),
    },
    drafts: { runTimers: overrides.runTimers },
  } as unknown as WorkerContainer;
}

function networkError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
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

  it("waits patiently through transient database errors during a restart and recovers", async () => {
    let nowMs = Date.parse("2026-12-10T13:05:08Z");
    const captured: string[] = [];
    let startupAttempts = 0;
    let syncAttempts = 0;
    const container = fakeContainer({
      now: () => new Date(nowMs),
      recoverInterruptedRuns: async () => {
        startupAttempts += 1;
        if (startupAttempts === 1) throw networkError("ECONNREFUSED", "connect ECONNREFUSED");
        return 0;
      },
      queueNightlyIfDue: async () => {
        syncAttempts += 1;
        if (syncAttempts <= 2) throw networkError("ENOTFOUND", "getaddrinfo ENOTFOUND db");
        // Database is back; end the test with a non-transient error.
        throw new Error("test over");
      },
      runTimers: async () => ({ drafts: 0, autoPicks: 0, extensions: 0 }),
      capture: (_thrown, context) => captured.push(context.label),
    });

    await expect(
      runSchedule(container, {
        dbPatienceMs: 60_000,
        dbBackoffMs: [5_000, 10_000],
        sleep: async (milliseconds) => {
          nowMs += milliseconds;
        },
      }),
    ).rejects.toThrow("test over");

    expect(startupAttempts).toBe(2);
    expect(syncAttempts).toBe(3);
    // Transient errors were retried silently; only the final non-transient error was captured.
    expect(captured).toEqual(["job:sync"]);
  });

  it("escalates and exits once the database stays unavailable past the patience window", async () => {
    let nowMs = Date.parse("2026-12-10T13:05:08Z");
    const captured: string[] = [];
    const container = fakeContainer({
      now: () => new Date(nowMs),
      queueNightlyIfDue: async () => {
        throw new Error("Failed query", { cause: networkError("57P01", "admin shutdown") });
      },
      runTimers: async () => ({ drafts: 0, autoPicks: 0, extensions: 0 }),
      capture: (_thrown, context) => captured.push(context.label),
    });

    await expect(
      runSchedule(container, {
        dbPatienceMs: 15_000,
        dbBackoffMs: [5_000, 10_000],
        sleep: async (milliseconds) => {
          nowMs += milliseconds;
        },
      }),
    ).rejects.toThrow("Failed query");

    expect(captured).toEqual(["job:sync"]);
  });

  it("skips recording operation events for idle polling ticks, but records real work and defects", async () => {
    const recorded: Array<{ label: string; outcome: string }> = [];
    let syncTicks = 0;
    let draftTicks = 0;
    const container = fakeContainer({
      queueNightlyIfDue: async () => {
        syncTicks += 1;
        if (syncTicks === 1) return false;
        throw new Error("stop test");
      },
      runTimers: async () => {
        draftTicks += 1;
        if (draftTicks === 1) return { drafts: 0, autoPicks: 0, extensions: 0 };
        return { drafts: 1, autoPicks: 1, extensions: 0 };
      },
      recordOperation: (event) => {
        recorded.push({ label: event.label, outcome: event.outcome.kind });
      },
    });

    await expect(
      runSchedule(container, {
        sleep: async () => {},
      }),
    ).rejects.toThrow("stop test");

    expect(recorded).toContainEqual({ label: "job:startup", outcome: "ok" });
    expect(recorded).toContainEqual({ label: "job:sync", outcome: "defect" });
    expect(recorded).not.toContainEqual({ label: "job:sync", outcome: "ok" });
    expect(recorded).not.toContainEqual({ label: "job:value-products", outcome: "ok" });
    expect(recorded).not.toContainEqual({ label: "job:expire-trades", outcome: "ok" });
    expect(recorded).not.toContainEqual({ label: "job:wishlist-alerts", outcome: "ok" });
    expect(recorded).not.toContainEqual({ label: "job:prune-errors", outcome: "ok" });
    expect(recorded).not.toContainEqual({ label: "job:warm-images", outcome: "ok" });
    // Only the second draft-timers tick (which auto-picked) was recorded, not the idle first tick.
    const draftEvents = recorded.filter((event) => event.label === "job:draft-timers");
    expect(draftEvents.length).toBeGreaterThanOrEqual(1);
    expect(draftEvents.every((event) => event.outcome === "ok")).toBe(true);
    expect(draftEvents.length).toBe(draftTicks - 1);
  });

  it("retries a failed nightly prices sync with bounded backoff and resets on success", async () => {
    let nowMs = Date.parse("2026-12-10T04:00:00Z");
    const failedAt: number[] = [];
    const retryQueuedAt: number[] = [];
    let tick = 0;
    let queuedRun = false;
    let runNumber = 0;

    const container = fakeContainer({
      now: () => new Date(nowMs),
      queueNightlyIfDue: async () => {
        tick += 1;
        if (tick === 1) {
          queuedRun = true;
          return true;
        }
        if (tick > 20) throw new Error("stop test");
        return false;
      },
      queueSync: async (kind) => {
        expect(kind).toBe("prices");
        retryQueuedAt.push(nowMs);
        queuedRun = true;
        return true;
      },
      runNextQueuedSync: async () => {
        if (!queuedRun) return null;
        queuedRun = false;
        runNumber += 1;
        // Initial nightly fails, first retry fails, second retry succeeds.
        const status = runNumber < 3 ? "failed" : "succeeded";
        if (status === "failed") failedAt.push(nowMs);
        return { run: { id: runNumber, kind: "prices" }, status, summary: null };
      },
      runTimers: async () => ({ drafts: 0, autoPicks: 0, extensions: 0 }),
    });

    await expect(
      runSchedule(container, {
        nightlyRetryBackoffMs: [60_000, 180_000],
        sleep: async (milliseconds) => {
          nowMs += milliseconds;
        },
      }),
    ).rejects.toThrow("stop test");

    expect(runNumber).toBe(3);
    expect(retryQueuedAt).toHaveLength(2);
    expect(retryQueuedAt[0] - failedAt[0]).toBeGreaterThanOrEqual(60_000);
    expect(retryQueuedAt[1] - failedAt[1]).toBeGreaterThanOrEqual(180_000);
  });

  it("stops retrying a failed nightly prices sync once the retry limit is reached", async () => {
    let nowMs = Date.parse("2026-12-10T04:00:00Z");
    let tick = 0;
    let queuedRun = false;
    let runNumber = 0;
    const queuedRetries: number[] = [];

    const container = fakeContainer({
      now: () => new Date(nowMs),
      queueNightlyIfDue: async () => {
        tick += 1;
        if (tick === 1) {
          queuedRun = true;
          return true;
        }
        if (tick > 15) throw new Error("stop test");
        return false;
      },
      queueSync: async () => {
        queuedRetries.push(nowMs);
        queuedRun = true;
        return true;
      },
      runNextQueuedSync: async () => {
        if (!queuedRun) return null;
        queuedRun = false;
        runNumber += 1;
        return { run: { id: runNumber, kind: "prices" }, status: "failed", summary: null };
      },
      runTimers: async () => ({ drafts: 0, autoPicks: 0, extensions: 0 }),
    });

    await expect(
      runSchedule(container, {
        nightlyRetryBackoffMs: [30_000, 60_000],
        sleep: async (milliseconds) => {
          nowMs += milliseconds;
        },
      }),
    ).rejects.toThrow("stop test");

    // 1 initial run + 2 retries = 3 total attempts, then no more retries.
    expect(runNumber).toBe(3);
    expect(queuedRetries).toHaveLength(2);
  });

  it("does not schedule a nightly retry when a manual full sync fails", async () => {
    let nowMs = Date.parse("2026-12-10T04:00:00Z");
    let tick = 0;
    let queuedFull = true;
    const queueSync = vi.fn(async () => true);

    const container = fakeContainer({
      now: () => new Date(nowMs),
      queueNightlyIfDue: async () => {
        tick += 1;
        if (tick > 5) throw new Error("stop test");
        return false;
      },
      queueSync,
      runNextQueuedSync: async () => {
        if (!queuedFull) return null;
        queuedFull = false;
        return { run: { id: 1, kind: "full" }, status: "failed", summary: null };
      },
      runTimers: async () => ({ drafts: 0, autoPicks: 0, extensions: 0 }),
    });

    await expect(
      runSchedule(container, {
        nightlyRetryBackoffMs: [30_000],
        sleep: async (milliseconds) => {
          nowMs += milliseconds;
        },
      }),
    ).rejects.toThrow("stop test");

    expect(queueSync).not.toHaveBeenCalled();
  });

  it("warms a bounded batch of card images in the sync loop and continues on failure", async () => {
    let syncTicks = 0;
    const warmCalls: Array<number | undefined> = [];
    const recorded: Array<{ label: string; outcome: string }> = [];
    const captured: string[] = [];

    const container = fakeContainer({
      queueNightlyIfDue: async () => {
        syncTicks += 1;
        if (syncTicks > 2) throw new Error("stop test");
        return false;
      },
      warmCardImages: async (options) => {
        warmCalls.push(options?.limit);
        if (warmCalls.length === 1) {
          return { checked: 50, downloaded: 12, skipped: 38, failed: 0 };
        }
        throw new Error("disk full");
      },
      runTimers: async () => ({ drafts: 0, autoPicks: 0, extensions: 0 }),
      recordOperation: (event) => {
        recorded.push({ label: event.label, outcome: event.outcome.kind });
      },
      capture: (_thrown, context) => captured.push(context.label),
    });

    await expect(
      runSchedule(container, {
        sleep: async () => {},
      }),
    ).rejects.toThrow("stop test");

    expect(warmCalls).toEqual([50, 50]);
    expect(recorded).toContainEqual({ label: "job:warm-images", outcome: "ok" });
    expect(recorded).toContainEqual({ label: "job:warm-images", outcome: "defect" });
    expect(captured).toContain("job:warm-images");
  });

  it("backs off image warming once caught up and re-arms after a sync finishes", async () => {
    let nowMs = Date.parse("2026-12-10T10:00:00Z");
    let syncTicks = 0;
    const warmCallTicks: number[] = [];

    const container = fakeContainer({
      now: () => new Date(nowMs),
      queueNightlyIfDue: async () => {
        syncTicks += 1;
        if (syncTicks > 6) throw new Error("stop test");
        return false;
      },
      runNextQueuedSync: async () => {
        // Trigger a completed sync on tick 4 to verify warming re-arms immediately.
        if (syncTicks === 4) {
          return { run: { id: 1, kind: "prices" }, status: "succeeded", summary: null };
        }
        return null;
      },
      warmCardImages: async () => {
        warmCallTicks.push(syncTicks);
        return { checked: 100, downloaded: 0, skipped: 100, failed: 0 };
      },
      runTimers: async () => ({ drafts: 0, autoPicks: 0, extensions: 0 }),
    });

    await expect(
      runSchedule(container, {
        warmImagesIdleIntervalMs: 60 * 60_000,
        sleep: async (milliseconds) => {
          nowMs += milliseconds;
        },
      }),
    ).rejects.toThrow("stop test");

    // Tick 1 warms and finds nothing left -> ticks 2 & 3 skip (still within 1h idle window) ->
    // tick 4 runs a sync which re-arms warming -> ticks 5 & 6 skip again.
    expect(warmCallTicks).toEqual([1, 4]);
  });

  it("skips image warming completely when warmImagesEnabled is false", async () => {
    let syncTicks = 0;
    const warmCardImages = vi.fn(async () => ({
      checked: 0,
      downloaded: 0,
      skipped: 0,
      failed: 0,
    }));
    const container = fakeContainer({
      warmImagesEnabled: false,
      queueNightlyIfDue: async () => {
        syncTicks += 1;
        if (syncTicks > 2) throw new Error("stop test");
        return false;
      },
      warmCardImages,
      runTimers: async () => ({ drafts: 0, autoPicks: 0, extensions: 0 }),
    });

    await expect(
      runSchedule(container, {
        sleep: async () => {},
      }),
    ).rejects.toThrow("stop test");

    expect(warmCardImages).not.toHaveBeenCalled();
  });

  it("expires stale trades and sends wishlist price alerts in the sync loop", async () => {
    let syncTicks = 0;
    const recorded: Array<{ label: string; outcome: string }> = [];
    const container = fakeContainer({
      queueNightlyIfDue: async () => {
        syncTicks += 1;
        if (syncTicks > 1) throw new Error("stop test");
        return false;
      },
      expireStaleTrades: async () => 2,
      sendWishlistPriceAlerts: async () => ({ alerted: 1, cleared: 0, failed: 0 }),
      runTimers: async () => ({ drafts: 0, autoPicks: 0, extensions: 0 }),
      recordOperation: (event) => {
        recorded.push({ label: event.label, outcome: event.outcome.kind });
      },
    });

    await expect(
      runSchedule(container, {
        sleep: async () => {},
      }),
    ).rejects.toThrow("stop test");

    expect(recorded).toContainEqual({ label: "job:expire-trades", outcome: "ok" });
    expect(recorded).toContainEqual({ label: "job:wishlist-alerts", outcome: "ok" });
  });
});

describe("isTransientDatabaseError", () => {
  it("recognizes network and Postgres shutdown codes, including wrapped causes", () => {
    expect(isTransientDatabaseError(networkError("ENOTFOUND", "getaddrinfo ENOTFOUND db"))).toBe(
      true,
    );
    expect(isTransientDatabaseError(networkError("ECONNREFUSED", "connect ECONNREFUSED"))).toBe(
      true,
    );
    expect(
      isTransientDatabaseError(
        new Error("Failed query", { cause: networkError("57P01", "admin shutdown") }),
      ),
    ).toBe(true);
    expect(isTransientDatabaseError(new Error("Connection terminated unexpectedly"))).toBe(true);
  });

  it("does not treat pool misuse or application errors as transient", () => {
    expect(
      isTransientDatabaseError(new Error("Cannot use a pool after calling end on the pool")),
    ).toBe(false);
    expect(isTransientDatabaseError(new Error("one bad draft"))).toBe(false);
    expect(isTransientDatabaseError(null)).toBe(false);
  });
});
