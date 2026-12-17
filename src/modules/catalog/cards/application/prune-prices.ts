import { ok } from "@/shared/kernel";
import type { CardsDependencies } from "./ports";

/** Keep full daily price history for 90 days; older history is downsampled to weekly Mondays. */
const DAILY_PRICE_RETENTION_DAYS = 90;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The UTC YYYY-MM-DD cutoff day strictly before which non-Monday snapshots are pruned. */
export function dailyPriceCutoffDay(now: Date, retentionDays = DAILY_PRICE_RETENTION_DAYS): string {
  return new Date(now.getTime() - retentionDays * DAY_MS).toISOString().slice(0, 10);
}

/** Downsamples `price_snapshots` older than 90 days to weekly Mondays (Project #46, task #434). */
export function makePrunePriceSnapshots(dependencies: CardsDependencies) {
  const { unitOfWork, clock } = dependencies;

  async function prunePriceSnapshots(retentionDays = DAILY_PRICE_RETENTION_DAYS): Promise<number> {
    const cutoffDay = dailyPriceCutoffDay(clock.now(), retentionDays);
    const result = await unitOfWork.run<number, never>(async ({ catalog }) =>
      ok(await catalog.pruneOldPriceSnapshots(cutoffDay)),
    );
    return result.ok ? result.value : 0;
  }

  return { prunePriceSnapshots };
}
