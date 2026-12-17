import { createLogger, runWithLogContext } from "@/shared/logger";
import { realSleep } from "@/shared/runtime";
import type { WorkerContainer } from "../container";
import { print } from "../print";
import type { Command } from "./command";
import { isTransientDatabaseError } from "./transient-db";

export { isTransientDatabaseError };

const logger = createLogger("worker.schedule");

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const DEFAULT_DB_PATIENCE_MS = 3 * 60 * 1000;
const DEFAULT_DB_BACKOFF_MS: readonly number[] = [5_000, 10_000, 20_000, 30_000];
// Bounded retries when a nightly prices sync fails (5m, 15m, 1h), instead of waiting 24 hours.
const DEFAULT_NIGHTLY_RETRY_BACKOFF_MS: readonly number[] = [5 * 60_000, 15 * 60_000, 60 * 60_000];
// Low-priority background batch size so newly enabled sets warm steadily without blocking syncs.
const WARM_IMAGES_BATCH_LIMIT = 50;
// Once every enabled printing's image is already cached, wait an hour before re-scanning (a
// completed sync re-arms warming immediately).
const DEFAULT_WARM_IMAGES_IDLE_INTERVAL_MS = HOUR_MS;

type ScheduleTiming = Readonly<{
  sleep?: (milliseconds: number) => Promise<void>;
  dbPatienceMs?: number;
  dbBackoffMs?: readonly number[];
  nightlyRetryBackoffMs?: readonly number[];
  warmImagesIdleIntervalMs?: number;
}>;

type JobOptions = Readonly<{
  /**
   * `continue`: try again next time round (a draft timer, valuing products). `exit`: the loop
   * ends and the worker exits, so Docker restarts it (design doc 78, invariant 9).
   */
  onFailure: "continue" | "exit";
  isStopping: () => boolean;
  patience: PatienceTracker;
  sleep: (milliseconds: number) => Promise<void>;
}>;

type PatienceTracker = {
  unavailableSince: number | null;
  attempts: number;
  readonly patienceMs: number;
  readonly backoffMs: readonly number[];
};

function makePatienceTracker(timing: ScheduleTiming): PatienceTracker {
  return {
    unavailableSince: null,
    attempts: 0,
    patienceMs: timing.dbPatienceMs ?? DEFAULT_DB_PATIENCE_MS,
    backoffMs: timing.dbBackoffMs ?? DEFAULT_DB_BACKOFF_MS,
  };
}

function resetPatience(patience: PatienceTracker): void {
  patience.unavailableSince = null;
  patience.attempts = 0;
}

type NightlyRetryTracker = {
  attempts: number;
  retryAtMs: number | null;
  readonly backoffMs: readonly number[];
};

type ScheduledRetry =
  | Readonly<{ scheduled: true; attempt: number; maxAttempts: number; delayMs: number }>
  | Readonly<{ scheduled: false; attempts: number }>;

function makeNightlyRetryTracker(timing: ScheduleTiming): NightlyRetryTracker {
  return {
    attempts: 0,
    retryAtMs: null,
    backoffMs: timing.nightlyRetryBackoffMs ?? DEFAULT_NIGHTLY_RETRY_BACKOFF_MS,
  };
}

function resetNightlyRetry(tracker: NightlyRetryTracker): void {
  tracker.attempts = 0;
  tracker.retryAtMs = null;
}

function scheduleNightlyRetry(tracker: NightlyRetryTracker, nowMs: number): ScheduledRetry {
  const delayMs = tracker.backoffMs[tracker.attempts];
  if (delayMs === undefined) {
    tracker.retryAtMs = null;
    return { scheduled: false, attempts: tracker.attempts };
  }
  tracker.attempts += 1;
  tracker.retryAtMs = nowMs + delayMs;
  return {
    scheduled: true,
    attempt: tracker.attempts,
    maxAttempts: tracker.backoffMs.length,
    delayMs,
  };
}

/**
 * One run of a job: its log lines carry `job`, and a failure writes one `job failed` line (what
 * the "worker job down" alert in Grafana counts) and is stored as an error group. Transient DB
 * connectivity errors (e.g. during a host reboot) wait patiently with backoff before escalating.
 *
 * `work` returns `true` when it actually did work (and `false` on an idle polling tick) so no-op
 * ticks do not flood `operation_events` or generate needless SSD writes; defects are always saved.
 */
async function runJob(
  container: WorkerContainer,
  job: string,
  work: () => Promise<boolean>,
  options: JobOptions,
): Promise<"ok" | "deferred" | "failed"> {
  return runWithLogContext({ job }, async () => {
    const startedAtMs = performance.now();
    try {
      const didWork = await work();
      resetPatience(options.patience);
      if (didWork) {
        container.operationRecorder?.record({
          requestId: null,
          userId: null,
          kind: "job",
          label: `job:${job}`,
          outcome: { kind: "ok" },
          wallMs: performance.now() - startedAtMs,
          sqlCount: 0,
        });
      }
      return "ok";
    } catch (error) {
      if (isTransientDatabaseError(error)) {
        if (options.isStopping()) return "deferred";
        const now = container.clock.now().getTime();
        options.patience.unavailableSince ??= now;
        const elapsedMs = now - options.patience.unavailableSince;
        if (elapsedMs < options.patience.patienceMs) {
          const backoff = options.patience.backoffMs;
          const waitMs = backoff[Math.min(options.patience.attempts, backoff.length - 1)] ?? 5_000;
          options.patience.attempts += 1;
          logger.warn("database unavailable; waiting before retry", {
            job,
            waitMs,
            elapsedMs,
            error,
          });
          await sleepUnlessStopping(waitMs, options.isStopping, options.sleep);
          return "deferred";
        }
      }
      logger.error("job failed", { job, error });
      container.errorRecorder.capture(error, {
        source: "worker",
        label: `job:${job}`,
        requestId: null,
        userId: null,
        path: null,
      });
      container.operationRecorder?.record({
        requestId: null,
        userId: null,
        kind: "job",
        label: `job:${job}`,
        outcome: { kind: "defect" },
        wallMs: performance.now() - startedAtMs,
        sqlCount: 0,
      });
      if (options.onFailure === "exit") throw error;
      return "failed";
    }
  });
}

/** Waits up to `milliseconds`, checking every second whether to stop early. */
async function sleepUnlessStopping(
  milliseconds: number,
  isStopping: () => boolean,
  sleep: (milliseconds: number) => Promise<void>,
) {
  for (let waited = 0; waited < milliseconds && !isStopping(); waited += 1000) {
    await sleep(Math.min(1000, milliseconds - waited));
  }
}

/**
 * Queues the nightly sync when due, runs the next queued one, values products on new prices, and
 * once a day deletes old error occurrences.
 */
async function syncLoop(
  container: WorkerContainer,
  isStopping: () => boolean,
  timing: ScheduleTiming,
) {
  const { catalog, store, trades, notifications, manageErrors, clock } = container;
  const sleep = timing.sleep ?? realSleep;
  const patience = makePatienceTracker(timing);
  const nightlyRetry = makeNightlyRetryTracker(timing);
  const warmImagesEnabled = container.config?.warmImagesEnabled ?? false;
  const warmImagesIdleIntervalMs =
    timing.warmImagesIdleIntervalMs ?? DEFAULT_WARM_IMAGES_IDLE_INTERVAL_MS;
  let lastPrunedAt = 0;
  let nextWarmImagesAtMs = 0;
  while (!isStopping()) {
    // A failed sync ends the loop: the worker exits and Docker restarts it, rather than running on
    // without its database pool. Transient DB restarts wait patiently before escalating.
    const syncOutcome = await runJob(
      container,
      "sync",
      async () => {
        const queuedNightly = await catalog.queueNightlyIfDue();
        if (queuedNightly) {
          resetNightlyRetry(nightlyRetry);
          logger.info("queued the nightly prices sync");
        }
        let queuedRetry = false;
        if (
          !queuedNightly &&
          nightlyRetry.retryAtMs !== null &&
          clock.now().getTime() >= nightlyRetry.retryAtMs
        ) {
          nightlyRetry.retryAtMs = null;
          queuedRetry = await catalog.queueSync("prices");
          if (queuedRetry) {
            logger.info("queued nightly sync retry", {
              attempt: nightlyRetry.attempts,
              maxAttempts: nightlyRetry.backoffMs.length,
            });
          }
        }
        const result = await catalog.runNextQueuedSync();
        if (result === null) return queuedNightly || queuedRetry;
        logger.info("sync run finished", {
          runId: result.run.id,
          kind: result.run.kind,
          status: result.status,
        });
        // A sync may have enabled sets or added printings, so re-arm image warming right away.
        nextWarmImagesAtMs = 0;
        if (result.status === "succeeded") {
          resetNightlyRetry(nightlyRetry);
        } else if (result.run.kind === "prices") {
          const nextRetry = scheduleNightlyRetry(nightlyRetry, clock.now().getTime());
          if (nextRetry.scheduled) {
            logger.warn("nightly sync failed; scheduling retry", {
              runId: result.run.id,
              attempt: nextRetry.attempt,
              maxAttempts: nextRetry.maxAttempts,
              delayMs: nextRetry.delayMs,
            });
          } else {
            logger.error("nightly sync failed; retry limit reached", {
              runId: result.run.id,
              attempts: nextRetry.attempts,
            });
          }
        }
        await runJob(
          container,
          "sync-rules",
          async () => {
            const rules = await catalog.syncComprehensiveRules();
            if (!rules.skipped) {
              logger.info("comprehensive rules synced", {
                version: rules.version,
                rules: rules.ruleCount,
              });
            }
            return !rules.skipped;
          },
          { onFailure: "continue", isStopping, patience, sleep },
        );
        return true;
      },
      { onFailure: "exit", isStopping, patience, sleep },
    );
    if (syncOutcome === "deferred") continue;
    // New prices (or a first start): value sealed products for the resale floor (design
    // doc 27). Kind-priced products aren't for sale until this has run once.
    const valueOutcome = await runJob(
      container,
      "value-products",
      async () => {
        const valued = await store.valueProductsIfStale();
        if (valued !== null) {
          logger.info("valued products", {
            products: valued.products,
            priceDay: valued.priceDay,
            partial: valued.partial,
          });
        }
        return valued !== null;
      },
      { onFailure: "continue", isStopping, patience, sleep },
    );
    if (valueOutcome === "deferred") continue;
    // Expire open trade proposals past their 7-day window.
    const expireTradesOutcome = await runJob(
      container,
      "expire-trades",
      async () => {
        const expired = await trades.expireStaleTrades();
        if (expired > 0) logger.info("expired stale trades", { expired });
        return expired > 0;
      },
      { onFailure: "continue", isStopping, patience, sleep },
    );
    if (expireTradesOutcome === "deferred") continue;
    // Send deduplicated outbound alerts for wishlist cards that dropped to or below target price.
    const wishlistAlertsOutcome = await runJob(
      container,
      "wishlist-alerts",
      async () => {
        const report = await notifications.sendWishlistPriceAlerts();
        if (report.alerted > 0 || report.failed > 0) {
          logger.info("processed wishlist price alerts", report);
        }
        return report.alerted > 0;
      },
      { onFailure: "continue", isStopping, patience, sleep },
    );
    if (wishlistAlertsOutcome === "deferred") continue;
    // Error occurrences older than 30 days (design doc 78, invariant 7), at start and daily.
    if (clock.now().getTime() - lastPrunedAt >= DAY_MS) {
      const pruneOutcome = await runJob(
        container,
        "prune-errors",
        async () => {
          const pruned = await manageErrors.pruneErrors();
          if (pruned > 0) logger.info("pruned old error occurrences", { occurrences: pruned });
          return pruned > 0;
        },
        { onFailure: "continue", isStopping, patience, sleep },
      );
      if (pruneOutcome === "deferred") continue;
      const prunePricesOutcome = await runJob(
        container,
        "prune-price-snapshots",
        async () => {
          const pruned = await catalog.prunePriceSnapshots();
          if (pruned > 0) {
            logger.info("downsampled old price snapshots", { snapshots: pruned });
          }
          return pruned > 0;
        },
        { onFailure: "continue", isStopping, patience, sleep },
      );
      if (prunePricesOutcome === "deferred") continue;
      lastPrunedAt = clock.now().getTime();
    }
    if (warmImagesEnabled && !isStopping() && clock.now().getTime() >= nextWarmImagesAtMs) {
      const warmOutcome = await runJob(
        container,
        "warm-images",
        async () => {
          const warmed = await catalog.warmCardImages({
            limit: WARM_IMAGES_BATCH_LIMIT,
            isStopping,
          });
          if (warmed.downloaded > 0) {
            logger.info("warmed card images", {
              checked: warmed.checked,
              downloaded: warmed.downloaded,
              skipped: warmed.skipped,
              failed: warmed.failed,
            });
          } else if (warmed.failed === 0 && !isStopping()) {
            nextWarmImagesAtMs = clock.now().getTime() + warmImagesIdleIntervalMs;
          }
          return warmed.downloaded > 0;
        },
        { onFailure: "continue", isStopping, patience, sleep },
      );
      if (warmOutcome === "deferred") continue;
    }
    await sleepUnlessStopping(30_000, isStopping, sleep);
  }
}

async function draftTimerLoop(
  container: WorkerContainer,
  isStopping: () => boolean,
  timing: ScheduleTiming,
) {
  const sleep = timing.sleep ?? realSleep;
  const patience = makePatienceTracker(timing);
  while (!isStopping()) {
    const outcome = await runJob(
      container,
      "draft-timers",
      async () => {
        const report = await container.drafts.runTimers();
        for (const failure of report.failed ?? []) {
          if (failure.error !== undefined) {
            logger.error("draft timer failed", {
              draftId: Number(failure.draftId),
              error: failure.error,
            });
            container.errorRecorder.capture(failure.error, {
              source: "worker",
              label: "job:draft-timers",
              requestId: null,
              userId: null,
              path: null,
            });
          } else {
            logger.warn("draft timer skipped", {
              draftId: Number(failure.draftId),
              reason: failure.reason,
            });
          }
        }
        if (report.autoPicks > 0 || report.extensions > 0) {
          logger.info("draft timers ran", {
            drafts: report.drafts,
            autoPicks: report.autoPicks,
            extensions: report.extensions,
          });
        }
        return report.autoPicks > 0 || report.extensions > 0 || (report.failed?.length ?? 0) > 0;
      },
      { onFailure: "continue", isStopping, patience, sleep },
    );
    if (outcome === "deferred") continue;
    await sleepUnlessStopping(5_000, isStopping, sleep);
  }
}

/**
 * `pnpm worker schedule`: keep running; do the nightly sync and anything admins queue, and run
 * draft pick timers (design doc 17). The two loops run side by side: a sync can take minutes,
 * and a pick timer can't wait that long.
 */
export async function runSchedule(
  container: WorkerContainer,
  timing: ScheduleTiming = {},
): Promise<void> {
  const sleep = timing.sleep ?? realSleep;
  let stopping = false;
  // Ctrl+C in a terminal sends SIGINT; `docker compose stop` sends SIGTERM.
  const stop = () => {
    stopping = true;
    logger.info("stopping after the current step");
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  const isStopping = () => stopping;

  try {
    const startupPatience = makePatienceTracker(timing);
    while (!isStopping()) {
      const outcome = await runJob(
        container,
        "startup",
        async () => {
          const recovered = await container.catalog.recoverInterruptedRuns();
          if (recovered > 0) {
            logger.warn("marked interrupted sync runs as failed", { runs: recovered });
          }
          return true;
        },
        { onFailure: "exit", isStopping, patience: startupPatience, sleep },
      );
      if (outcome !== "deferred") break;
    }
    if (isStopping()) return;
    logger.info("worker started", { syncEverySeconds: 30, draftTimersEverySeconds: 5 });

    // Like Python's asyncio.gather: both loops run until both have stopped. If one fails, the
    // other is told to stop and the failure goes on up, so the worker exits (worker/index.ts).
    const stopOnFailure = (loop: Promise<void>) =>
      loop.catch((error: unknown) => {
        stopping = true;
        throw error;
      });
    await Promise.all([
      stopOnFailure(syncLoop(container, isStopping, timing)),
      stopOnFailure(draftTimerLoop(container, isStopping, timing)),
    ]);
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}

export const schedule: Command = (container) => runSchedule(container);

/** `pnpm worker draft-timers`: run the draft pick timers once and print what they did. */
export const draftTimers: Command = async (container) => {
  print(JSON.stringify(await container.drafts.runTimers()));
};
