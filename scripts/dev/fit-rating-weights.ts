import pg from "pg";
import type { Bracket } from "@/modules/decks/core/domain/brackets";
import { emptyRatingProfile, ratingFeatureVector } from "@/modules/decks/scoring/domain/rate";
import {
  fitLogisticWeights,
  type CalibrationSample,
} from "@/modules/decks/scoring/domain/calibrate";
import {
  powerTierForBracket,
  weightsForBracket,
  type PowerTier,
  type RatingWeights,
} from "@/modules/decks/scoring/domain/rating-weights";
import { isLand } from "@/modules/decks/core/domain/stats";
import { deckProfile } from "@/modules/decks/scoring/domain/suggest";
import {
  COMMANDER_PRECONS_SQL,
  deckLinesOf,
  PRINTING_COLUMNS,
  toCandidate,
  type PreconRow,
  type PrintingRow,
} from "./rating-fit-data";

// Fits the rating weights per power tier (logistic regression) against held-out cards of the
// Commander precons, and prints the result to paste into `RATING_WEIGHTS_BY_TIER` (rate.ts).

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const pool = new pg.Pool({ connectionString: url });

  try {
    const { rows: deckRows } = await pool.query<PreconRow>(`${COMMANDER_PRECONS_SQL} LIMIT 30`);

    const { rows: distractorRows } = await pool.query<PrintingRow>(
      `SELECT DISTINCT ON (oracle_id) ${PRINTING_COLUMNS}
       FROM printings
       WHERE type_line NOT ILIKE '%Land%'
       ORDER BY oracle_id, id
       LIMIT 300`,
    );
    const distractors = distractorRows.map(toCandidate);

    const tiers: Array<{ label: string; bracket: Bracket | null }> = [
      { label: "casual (B2)", bracket: 2 },
      { label: "upgraded (B3/baseline)", bracket: 3 },
      { label: "optimized (B4)", bracket: 4 },
    ];

    const samplesByTier = new Map<PowerTier, CalibrationSample[]>();
    for (const t of tiers) {
      samplesByTier.set(powerTierForBracket(t.bracket), []);
    }

    for (const deck of deckRows) {
      const lines = await deckLinesOf(pool, deck.cards);
      if (lines.length < 50) continue;

      const deckOracleIds = new Set(lines.map((l) => l.oracleId));
      const deckDistractors = distractors.filter((d) => !deckOracleIds.has(d.oracleId));

      const deckSpellIds = lines
        .filter((l) => !isLand(l.typeLine) || l.board === "commander")
        .map((l) => l.oracleId);
      const poolOracleIds = [
        ...new Set([...lines.map((l) => l.oracleId), ...deckDistractors.map((d) => d.oracleId)]),
      ];
      const { rows: simRows } = await pool.query<{ oracle_id: string; embed_sim: number }>(
        `SELECT c.oracle_id, avg(s.sim)::float8 AS embed_sim
           FROM card_embeddings c
           JOIN LATERAL (
             SELECT 1 - (c.embedding <=> d.embedding) AS sim
               FROM card_embeddings d
              WHERE d.oracle_id = ANY($1::text[])
                AND d.oracle_id <> c.oracle_id
              ORDER BY c.embedding <=> d.embedding
              LIMIT 5
           ) s ON true
          WHERE c.oracle_id = ANY($2::text[])
          GROUP BY c.oracle_id`,
        [deckSpellIds, poolOracleIds],
      );
      const embedSimByOracleId = new Map(simRows.map((r) => [r.oracle_id, Number(r.embed_sim)]));

      for (const t of tiers) {
        const eligible = lines.filter((l) => l.board === "main" && !isLand(l.typeLine));
        const step = Math.max(1, Math.floor(eligible.length / 10));
        const heldOutIds = new Set<string>();
        for (let i = 0; i < eligible.length && heldOutIds.size < 10; i += step) {
          heldOutIds.add(eligible[i].oracleId);
        }
        const remaining = lines.filter((l) => !heldOutIds.has(l.oracleId));
        const profile = deckProfile(remaining, "commander");
        const ratingProf = {
          ...emptyRatingProfile("commander"),
          ...profile,
        };
        const bucket = samplesByTier.get(powerTierForBracket(t.bracket))!;
        for (const card of eligible) {
          if (!heldOutIds.has(card.oracleId)) continue;
          const sim = embedSimByOracleId.get(card.oracleId);
          bucket.push({
            features: ratingFeatureVector(
              sim !== undefined ? { ...card.candidate, embedSim: sim } : card.candidate,
              ratingProf,
              { targetBracket: t.bracket },
            ),
            label: 1,
          });
        }
        for (const d of deckDistractors.slice(0, 60)) {
          const sim = embedSimByOracleId.get(d.oracleId);
          bucket.push({
            features: ratingFeatureVector(
              sim !== undefined ? { ...d, embedSim: sim } : d,
              ratingProf,
              { targetBracket: t.bracket },
            ),
            label: 0,
          });
        }
      }
    }

    console.log("Fitting logistic weights per PowerTier...");
    const fittedByTier: Record<PowerTier, RatingWeights> = {
      casual: fitLogisticWeights(samplesByTier.get("casual")!, weightsForBracket(2)),
      upgraded: fitLogisticWeights(samplesByTier.get("upgraded")!, weightsForBracket(3)),
      optimized: fitLogisticWeights(samplesByTier.get("optimized")!, weightsForBracket(4)),
    };
    console.log("Fitted RATING_WEIGHTS_BY_TIER:");
    console.log(JSON.stringify(fittedByTier, null, 2));
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
