import { ok } from "@/shared/kernel";
import type {
  LimitedFormat,
  LimitedRatingRow,
  OutsideDependencies,
  OutsideServices,
} from "./ports";

// `pnpm worker sync-limited-ratings <EXPANSION> [SET]` (design doc 77, ADR 0032): one set's 17Lands
// game data, totalled per card and saved as GIH WR. Run by hand: each run downloads one big file.

export type LimitedRatingsSyncSummary = Readonly<{
  setCode: string;
  /** 17Lands has no dump for this set and format: nothing changed. */
  notFound: boolean;
  saved: number;
  /** 17Lands names no catalog card matched, so they have no rating. */
  unmatched: readonly string[];
}>;

export type LimitedRatingsSyncInput = Readonly<{
  /** 17Lands' expansion code (usually the set code). */
  expansion: string;
  /** Our set code, when it differs from 17Lands'. */
  setCode?: string;
  format?: LimitedFormat;
}>;

export function makeLimitedRatingsSync(dependencies: OutsideDependencies) {
  const { unitOfWork, clock, seventeenLands: gateway } = dependencies;

  async function inTransaction<T>(work: (services: OutsideServices) => Promise<T>): Promise<T> {
    const result = await unitOfWork.run<T, never>(async (services) => ok(await work(services)));
    if (!result.ok) throw new Error("unreachable");
    return result.value;
  }

  async function syncLimitedRatings(
    input: LimitedRatingsSyncInput,
  ): Promise<LimitedRatingsSyncSummary> {
    const expansion = input.expansion.trim().toUpperCase();
    const setCode = (input.setCode ?? expansion).trim().toUpperCase();
    if (!gateway) throw new Error("no 17Lands gateway is wired in");

    const totals = await gateway.gameInHandTotals(expansion, input.format ?? "PremierDraft");
    if (totals === null) return { setCode, notFound: true, saved: 0, unmatched: [] };

    return inTransaction(async ({ limitedRatings }) => {
      if (!limitedRatings) throw new Error("no limited ratings repository is wired in");
      const oracleIds = await limitedRatings.resolveOracleIds(
        setCode,
        totals.map((card) => card.name),
      );
      const rows: LimitedRatingRow[] = [];
      const unmatched: string[] = [];
      for (const card of totals) {
        const oracleId = oracleIds.get(card.name);
        if (oracleId === undefined) {
          unmatched.push(card.name);
          continue;
        }
        rows.push({
          oracleId,
          gamesInHand: card.gamesInHand,
          winRateInHand: card.winsInHand / card.gamesInHand,
        });
      }
      await limitedRatings.replaceSetRatings(setCode, rows, clock.now());
      return { setCode, notFound: false, saved: rows.length, unmatched };
    });
  }

  return { syncLimitedRatings };
}
