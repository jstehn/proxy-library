import { createLogger, runWithLogContext } from "@/shared/logger";
import { realSleep } from "@/shared/runtime";
import type { WorkerContainer } from "../container";
import { print } from "../print";
import type { Command } from "./command";

const logger = createLogger("worker.schedule");

/** Waits up to `milliseconds`, checking every second whether to stop early. */
async function sleepUnlessStopping(milliseconds: number, isStopping: () => boolean) {
  for (let waited = 0; waited < milliseconds && !isStopping(); waited += 1000) {
    await realSleep(1000);
  }
}

/** Queues the nightly sync when due, runs the next queued one, and values products on new prices. */
async function syncLoop(container: WorkerContainer, isStopping: () => boolean) {
  const { catalog, store } = container;
  while (!isStopping()) {
    // An error here is not caught: the loop ends, the worker exits and Docker restarts it
    // (design doc 78, invariant 9), rather than running on without its database pool.
    await runWithLogContext({ job: "sync" }, async () => {
      if (await catalog.queueNightlyIfDue()) logger.info("queued the nightly prices sync");
      const result = await catalog.runNextQueuedSync();
      if (result === null) return;
      logger.info("sync run finished", {
        runId: result.run.id,
        kind: result.run.kind,
        status: result.status,
      });
      try {
        const rules = await catalog.syncComprehensiveRules();
        if (!rules.skipped) {
          logger.info("comprehensive rules synced", {
            version: rules.version,
            rules: rules.ruleCount,
          });
        }
      } catch (error) {
        logger.error("comprehensive rules sync failed", { runId: result.run.id, error });
      }
    });
    // New prices (or a first start): value sealed products for the resale floor (design
    // doc 27). Kind-priced products aren't for sale until this has run once.
    await runWithLogContext({ job: "value-products" }, async () => {
      try {
        const valued = await store.valueProductsIfStale();
        if (valued !== null) {
          logger.info("valued products", {
            products: valued.products,
            priceDay: valued.priceDay,
            partial: valued.partial,
          });
        }
      } catch (error) {
        logger.error("valuing products failed", { error });
      }
    });
    await sleepUnlessStopping(30_000, isStopping);
  }
}

async function draftTimerLoop(container: WorkerContainer, isStopping: () => boolean) {
  while (!isStopping()) {
    await runWithLogContext({ job: "draft-timers" }, async () => {
      try {
        const report = await container.drafts.runTimers();
        if (report.autoPicks > 0 || report.extensions > 0) {
          logger.info("draft timers ran", {
            drafts: report.drafts,
            autoPicks: report.autoPicks,
            extensions: report.extensions,
          });
        }
      } catch (error) {
        // Try again in 5 seconds. Which draft failed is not known here yet: one draft's error
        // still stops the round for the rest (backlog: "draft timers and resets").
        logger.error("draft timers failed", { error });
      }
    });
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
