// Pluggable salt analyzer & edit-preview salt delta (design doc 80 §4.3 #1).
import type { CardSalt, FeelBadCategory } from "@/modules/catalog";
import { isPlayed, type DeckLine } from "@/modules/decks/core/client";
import type { DeckAnalysisContext, DeckAnalyzer } from "./analyzer";

export type SaltCardScore = Readonly<{
  name: string;
  salt: number;
}>;

export type SaltTop100Match = Readonly<{
  name: string;
  salt: number;
  rank: number | null;
}>;

export type SaltAnalysis = Readonly<{
  /** Compact one-line summary: average, top-5 names with scores, and feel-bad category counts. */
  summary: string;
  averageSalt: number;
  scoredCards: number;
  totalCards: number;
  top10: readonly SaltCardScore[];
  top100Threshold: number | null;
  inTop100: readonly SaltTop100Match[];
  feelBadCounts: Readonly<Partial<Record<FeelBadCategory, number>>>;
  feelBadCards?: Readonly<Partial<Record<FeelBadCategory, readonly string[]>>>;
}>;

export type CardSaltChange = Readonly<{
  card: string;
  action: "add" | "cut";
  salt: number | null;
}>;

export type SaltPreviewDelta = Readonly<{
  beforeAverage: number;
  afterAverage: number;
  delta: number;
  changes: readonly CardSaltChange[];
}>;

const FEEL_BAD_SHORT_LABELS: Readonly<Record<FeelBadCategory, string>> = {
  mass_land_destruction: "MLD",
  mass_artifact_destruction: "MAD",
  theft: "theft",
  extra_turns: "extra-turns",
  stax_taxes: "stax",
  slow_turn: "slow",
};

function roundTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

function playedUniqueLines(lines: readonly DeckLine[]): DeckLine[] {
  const seen = new Set<string>();
  const result: DeckLine[] = [];
  for (const line of lines) {
    if (!isPlayed(line.board)) continue;
    if (seen.has(line.oracleId)) continue;
    seen.add(line.oracleId);
    result.push(line);
  }
  return result;
}

function averageSaltOfLines(
  lines: readonly DeckLine[],
  saltByOracleId: ReadonlyMap<string, CardSalt>,
): { average: number; scored: number; total: number } {
  let sum = 0;
  let scored = 0;
  let total = 0;
  for (const line of lines) {
    if (!isPlayed(line.board)) continue;
    total += line.quantity;
    const score = saltByOracleId.get(line.oracleId)?.salt;
    if (score !== null && score !== undefined) {
      sum += score * line.quantity;
      scored += line.quantity;
    }
  }
  return {
    average: scored > 0 ? roundTwo(sum / scored) : 0,
    scored,
    total,
  };
}

/** Pluggable `salt` analyzer for `get_deck include: ['salt']`. */
export const saltAnalyzer: DeckAnalyzer<"salt", SaltAnalysis> = {
  name: "salt",
  kind: "heuristic",
  requires: { salt: true, features: true },
  analyze(context: DeckAnalysisContext): SaltAnalysis {
    const saltByOracleId = context.saltByOracleId ?? new Map<string, CardSalt>();
    const featuresByOracleId = context.featuresByOracleId;
    const lines = context.overview.view.lines;
    const uniqueLines = playedUniqueLines(lines);

    const { average, scored, total } = averageSaltOfLines(lines, saltByOracleId);

    const scoredUnique: SaltCardScore[] = [];
    for (const line of uniqueLines) {
      const score = saltByOracleId.get(line.oracleId)?.salt;
      if (score !== null && score !== undefined) {
        scoredUnique.push({ name: line.name, salt: score });
      }
    }
    scoredUnique.sort(
      (left, right) => right.salt - left.salt || left.name.localeCompare(right.name),
    );
    const top10 = scoredUnique.slice(0, 10);

    const top100Snapshot = context.saltTop100 ?? null;
    const top100Threshold = top100Snapshot !== null ? top100Snapshot.threshold : null;
    const rankByName = new Map<string, number>();
    if (top100Snapshot !== null) {
      for (const entry of top100Snapshot.entries) {
        rankByName.set(entry.cardName.trim().toLowerCase(), entry.rank);
      }
    }

    const inTop100: SaltTop100Match[] = [];
    for (const card of scoredUnique) {
      const rank = rankByName.get(card.name.trim().toLowerCase()) ?? null;
      const meetsThreshold =
        top100Threshold !== null && top100Threshold > 0 && card.salt >= top100Threshold;
      if (rank !== null || meetsThreshold) {
        inTop100.push({ name: card.name, salt: card.salt, rank });
      }
    }

    const feelBadMap = new Map<FeelBadCategory, string[]>();
    for (const line of uniqueLines) {
      const categories = featuresByOracleId?.get(line.oracleId)?.feelBadCategories ?? [];
      for (const category of categories) {
        const list = feelBadMap.get(category) ?? [];
        list.push(line.name);
        feelBadMap.set(category, list);
      }
    }

    const feelBadCounts: Partial<Record<FeelBadCategory, number>> = {};
    const feelBadCards: Partial<Record<FeelBadCategory, readonly string[]>> = {};
    for (const [category, names] of feelBadMap) {
      feelBadCounts[category] = names.length;
      feelBadCards[category] = names;
    }

    const top5Text = top10
      .slice(0, 5)
      .map((card) => `${card.name} (${card.salt.toFixed(2)})`)
      .join(", ");
    const feelBadText = Object.entries(feelBadCounts)
      .map(([category, count]) => `${FEEL_BAD_SHORT_LABELS[category as FeelBadCategory]} ${count}`)
      .join(", ");
    const summaryParts = [
      `Avg salt ${average.toFixed(2)}`,
      ...(top5Text !== "" ? [`Top 5: ${top5Text}`] : []),
      ...(feelBadText !== "" ? [`Feel-bad: ${feelBadText}`] : ["Feel-bad: none"]),
    ];

    return {
      summary: summaryParts.join(" · "),
      averageSalt: average,
      scoredCards: scored,
      totalCards: total,
      top10,
      top100Threshold,
      inTop100,
      feelBadCounts,
      ...(context.options?.includeNames === true ? { feelBadCards } : {}),
    };
  },
};

/** Compute before/after salt average and per-card salt delta for `edit_deck` previews. */
export function computeSaltDelta(
  beforeLines: readonly DeckLine[],
  afterLines: readonly DeckLine[],
  quantityChanges: ReadonlyArray<
    Readonly<{ oracleId: string; name: string; beforeQuantity: number; afterQuantity: number }>
  >,
  saltByOracleId: ReadonlyMap<string, CardSalt>,
): SaltPreviewDelta | null {
  const actualChanges = quantityChanges.filter(
    (change) => change.beforeQuantity !== change.afterQuantity,
  );
  if (actualChanges.length === 0) return null;

  const before = averageSaltOfLines(beforeLines, saltByOracleId);
  const after = averageSaltOfLines(afterLines, saltByOracleId);
  const changes: CardSaltChange[] = actualChanges.map((change) => ({
    card: change.name,
    action: change.afterQuantity > change.beforeQuantity ? "add" : "cut",
    salt: saltByOracleId.get(change.oracleId)?.salt ?? null,
  }));

  return {
    beforeAverage: before.average,
    afterAverage: after.average,
    delta: roundTwo(after.average - before.average),
    changes,
  };
}
