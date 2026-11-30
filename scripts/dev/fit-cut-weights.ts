import pg from "pg";
import type { Bracket } from "@/modules/decks/core/domain/brackets";
import { isLand } from "@/modules/decks/core/domain/stats";
import {
  areaUnderCurve,
  fitLogisticWeights,
  type CalibrationSample,
} from "@/modules/decks/scoring/domain/calibrate";
import { emptyRatingProfile, ratingFeatureVector } from "@/modules/decks/scoring/domain/rate";
import { weightsForBracket, type PowerTier } from "@/modules/decks/scoring/domain/rating-weights";
import { deckProfile } from "@/modules/decks/scoring/domain/suggest";
import { COMMANDER_PRECONS_SQL, deckLinesOf, type PreconRow } from "./rating-fit-data";

// Fits rating weights for CUTS (design doc 76, step 4): which cards of a deck players keep and
// which they take out. The data is what's already in the database: a card of a Commander precon
// that few EDHREC decks under the same commander still play was cut by players; one that most
// still play was kept. The fit is checked on precons it didn't see (area under the ROC curve),
// against the suggestion weights, and prints a table only worth pasting if it does better.
//
// Leakage: the label comes from EDHREC inclusion, and EDHREC inclusion and lift are inputs of the
// rating. The candidates here carry no EDHREC signal, so those two inputs are zero for every
// sample (asserted below) and their weights stay as they are.
//
// Run: pnpm exec tsx scripts/dev/fit-cut-weights.ts (needs `pnpm worker sync-edhrec` data).

/** A precon card most EDHREC decks under its commander still play: a keep. */
const KEEP_FROM = 0.35;
/** A precon card few of them play: a cut. Cards in between are left out as unclear. */
const CUT_BELOW = 0.1;
/** A fit has to beat the suggestion weights by this much AUC on unseen precons to be worth it. */
const WORTH_IT = 0.02;

const TIERS: ReadonlyArray<{ tier: PowerTier; bracket: Bracket }> = [
  { tier: "casual", bracket: 2 },
  { tier: "upgraded", bracket: 3 },
  { tier: "optimized", bracket: 4 },
];

type Split = { train: CalibrationSample[]; test: CalibrationSample[] };

async function inclusionUnder(pool: pg.Pool, commanderOracleId: string) {
  const { rows } = await pool.query<{ card_oracle_id: string; inclusion_rate: number }>(
    `SELECT c.card_oracle_id, c.inclusion_rate
       FROM edhrec_commander_cards c
       JOIN edhrec_commanders e USING (commander_oracle_id)
      WHERE c.commander_oracle_id = $1 AND e.status = 'ok'`,
    [commanderOracleId],
  );
  return rows.length === 0
    ? null
    : new Map(rows.map((row) => [row.card_oracle_id, Number(row.inclusion_rate)]));
}

function keepOrCut(inclusion: number): 0 | 1 | null {
  if (inclusion >= KEEP_FROM) return 1;
  if (inclusion < CUT_BELOW) return 0;
  return null;
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const pool = new pg.Pool({ connectionString: url });

  try {
    const { rows: precons } = await pool.query<PreconRow>(COMMANDER_PRECONS_SQL);
    const splits = new Map<PowerTier, Split>(
      TIERS.map(({ tier }) => [tier, { train: [], test: [] }]),
    );
    let decksUsed = 0;

    for (const precon of precons) {
      const lines = await deckLinesOf(pool, precon.cards);
      const commander = lines.find((line) => line.board === "commander");
      if (!commander || lines.length < 50) continue;
      const inclusion = await inclusionUnder(pool, commander.oracleId);
      if (inclusion === null) continue;

      // Every other usable precon is held out, so the check runs on decks the fit never saw.
      const half = decksUsed % 2 === 0 ? "train" : "test";
      decksUsed += 1;
      // Cut ranking rates cards that are in the deck, so the profile is the whole deck.
      const profile = { ...emptyRatingProfile("commander"), ...deckProfile(lines, "commander") };
      const rated = lines.filter((line) => line.board === "main" && !isLand(line.typeLine));
      for (const { tier, bracket } of TIERS) {
        for (const line of rated) {
          const label = keepOrCut(inclusion.get(line.oracleId) ?? 0);
          if (label === null) continue;
          const features = ratingFeatureVector(line.candidate, profile, { targetBracket: bracket });
          if (features.edhrecInclusion !== 0 || features.edhrecLift !== 0) {
            throw new Error(`EDHREC leaked into the features of ${line.name}`);
          }
          splits.get(tier)![half].push({ features, label });
        }
      }
    }

    console.log(`Precons with EDHREC data for their commander: ${decksUsed}`);
    if (decksUsed < 4) {
      console.log("Too few to fit. Run `pnpm worker sync-edhrec` first.");
      return;
    }

    const fitted: Partial<Record<PowerTier, ReturnType<typeof weightsForBracket>>> = {};
    for (const { tier, bracket } of TIERS) {
      const { train, test } = splits.get(tier)!;
      const current = weightsForBracket(bracket);
      const cutWeights = fitLogisticWeights(train, current);
      const before = areaUnderCurve(test, current);
      const after = areaUnderCurve(test, cutWeights);
      const keeps = test.filter((sample) => sample.label === 1).length;
      console.log(
        `${tier}: held-out AUC ${before.toFixed(3)} with the suggestion weights, ` +
          `${after.toFixed(3)} with cut weights (${keeps} keeps, ${test.length - keeps} cuts)`,
      );
      if (after - before >= WORTH_IT) fitted[tier] = cutWeights;
    }

    if (Object.keys(fitted).length === 0) {
      console.log("The cut weights don't do better on unseen precons: keep the guard rail only.");
      return;
    }
    console.log("Fitted CUT_WEIGHTS_BY_TIER (the tiers that did better):");
    console.log(JSON.stringify(fitted, null, 2));
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
