import { createLogger, runWithLogContext } from "@/shared/logger";
import { realSleep } from "@/shared/runtime";
import type { WorkerContainer } from "../container";
import { print } from "../print";
import type { Command } from "./command";

const logger = createLogger("worker.schedule");

const DAY_MS = 24 * 60 * 60 * 1000;

type JobOptions = Readonly<{
  /**
   * `continue`: try again next time round (a draft timer, valuing products). `exit`: the loop
   * ends and the worker exits, so Docker restarts it (design doc 78, invariant 9).
   */
  onFailure: "continue" | "exit";
}>;

/**
 * One run of a job: its log lines carry `job`, and a failure writes one `job failed` line (what
 * the "worker job down" alert in Grafana counts) and is stored as an error group.
 */
async function runJob(
  container: WorkerContainer,
  job: string,
  work: () => Promise<void>,
  options: JobOptions,
): Promise<void> {
  await runWithLogContext({ job }, async () => {
    try {
      await work();
    } catch (error) {
      logger.error("job failed", { job, error });
      container.errorRecorder.capture(error, {
        source: "worker",
        label: `job:${job}`,
        requestId: null,
        userId: null,
        path: null,
      });
      if (options.onFailure === "exit") throw error;
    }
  });
}

/** Waits up to `milliseconds`, checking every second whether to stop early. */
async function sleepUnlessStopping(milliseconds: number, isStopping: () => boolean) {
  for (let waited = 0; waited < milliseconds && !isStopping(); waited += 1000) {
    await realSleep(1000);
  }
}

/**
 * Queues the nightly sync when due, runs the next queued one, values products on new prices, and
 * once a day deletes old error occurrences.
 */
async function syncLoop(container: WorkerContainer, isStopping: () => boolean) {
  const { catalog, store, manageErrors, clock } = container;
  let lastPrunedAt = 0;
  while (!isStopping()) {
    // A failed sync ends the loop: the worker exits and Docker restarts it, rather than running on
    // without its database pool.
    await runJob(
      container,
      "sync",
      async () => {
        if (await catalog.queueNightlyIfDue()) logger.info("queued the nightly prices sync");
        const result = await catalog.runNextQueuedSync();
        if (result === null) return;
        logger.info("sync run finished", {
          runId: result.run.id,
          kind: result.run.kind,
          status: result.status,
        });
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
          },
          { onFailure: "continue" },
        );
      },
      { onFailure: "exit" },
    );
    // New prices (or a first start): value sealed products for the resale floor (design
    // doc 27). Kind-priced products aren't for sale until this has run once.
    await runJob(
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
      },
      { onFailure: "continue" },
    );
    // Error occurrences older than 30 days (design doc 78, invariant 7), at start and daily.
    if (clock.now().getTime() - lastPrunedAt >= DAY_MS) {
      lastPrunedAt = clock.now().getTime();
      await runJob(
        container,
        "prune-errors",
        async () => {
          const pruned = await manageErrors.pruneErrors();
          if (pruned > 0) logger.info("pruned old error occurrences", { occurrences: pruned });
        },
        { onFailure: "continue" },
      );
    }
    await sleepUnlessStopping(30_000, isStopping);
  }
}

async function draftTimerLoop(container: WorkerContainer, isStopping: () => boolean) {
  while (!isStopping()) {
    // Which draft failed is not known here yet: one draft's error still stops the round for the
    // rest (backlog: "draft timers and resets"). Tried again in 5 seconds.
    await runJob(
      container,
      "draft-timers",
      async () => {
        const report = await container.drafts.runTimers();
        if (report.autoPicks > 0 || report.extensions > 0) {
          logger.info("draft timers ran", {
            drafts: report.drafts,
            autoPicks: report.autoPicks,
            extensions: report.extensions,
          });
        }
      },
      { onFailure: "continue" },
    );
    await sleepUnlessStopping(5_000, isStopping);
  }
}

/**
 * `pnpm worker schedule`: keep running; do the nightly sync and anything admins queue, and run
 * draft pick timers (design doc 17). The two loops run side by side: a sync can take minutes,
 * and a pick timer can't wait that long.
 */
export const schedule: Command = async (container) => {
  const recovered = await container.catalog.recoverInterruptedRuns();
  if (recovered > 0) logger.warn("marked interrupted sync runs as failed", { runs: recovered });
  logger.info("worker started", { syncEverySeconds: 30, draftTimersEverySeconds: 5 });

  let stopping = false;
  // Ctrl+C in a terminal sends SIGINT; `docker compose stop` sends SIGTERM.
  const stop = () => {
    stopping = true;
    logger.info("stopping after the current step");
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);

  // Like Python's asyncio.gather: both loops run until both have stopped. If one fails, the
  // other is told to stop and the failure goes on up, so the worker exits (worker/index.ts).
  const isStopping = () => stopping;
  const stopOnFailure = (loop: Promise<void>) =>
    loop.catch((error: unknown) => {
      stopping = true;
      throw error;
    });
  await Promise.all([
    stopOnFailure(syncLoop(container, isStopping)),
    stopOnFailure(draftTimerLoop(container, isStopping)),
  ]);
};

/** `pnpm worker draft-timers`: run the draft pick timers once and print what they did. */
export const draftTimers: Command = async (container) => {
  print(JSON.stringify(await container.drafts.runTimers()));
};
