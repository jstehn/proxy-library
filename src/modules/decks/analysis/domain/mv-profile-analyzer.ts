// Pluggable MV-profile analyzer for artifact & MV-scaling decks (design doc 80 §4.3 #4).
import { isPlayed, type DeckLine } from "@/modules/decks/core/client";
import { hasTypeWord, isCreature, isLand } from "@/shared/mtg";
import type { DeckAnalysisContext, DeckAnalyzer } from "./analyzer";

export type MvBucket = "0-1" | "2-3" | "4-5" | "6-7" | "8+";

export type MvHistogram = Readonly<Record<MvBucket, number>>;

export type RevealUntilRate = Readonly<{
  card: string;
  targetKind: "artifact" | "creature" | "nonland";
  matchingHits: number;
  librarySize: number;
  expectedCardsRevealed: number;
  highMvHitPct: number;
  landHitPct: number;
}>;

export type ScalingFlag = Readonly<{
  card: string;
  reason: string;
}>;

export type MvProfileAnalysis = Readonly<{
  histogramByType: Readonly<Record<string, MvHistogram>>;
  fodderVsPayoff: Readonly<{
    sacFodderCount: number;
    tokenMakerCount: number;
    ltbValueCount: number;
    highMvPayoffCount: number;
  }>;
  revealUntilRates: readonly RevealUntilRate[];
  /** Top 5 highest-MV recursion targets (nonland artifacts/creatures). */
  topRecursionTargets: readonly Readonly<{ name: string; mv: number }>[];
  scalingFlags: readonly ScalingFlag[];
}>;

function emptyHistogram(): Record<MvBucket, number> {
  return { "0-1": 0, "2-3": 0, "4-5": 0, "6-7": 0, "8+": 0 };
}

function bucketFor(manaValue: number): MvBucket {
  if (manaValue <= 1) return "0-1";
  if (manaValue <= 3) return "2-3";
  if (manaValue <= 5) return "4-5";
  if (manaValue <= 7) return "6-7";
  return "8+";
}

function primaryHistogramTypes(typeLine: string): readonly string[] {
  const keys: string[] = [];
  if (hasTypeWord(typeLine, ["Artifact"])) keys.push("artifact");
  if (isCreature(typeLine)) keys.push("creature");
  if (hasTypeWord(typeLine, ["Instant", "Sorcery"])) keys.push("instant_sorcery");
  if (hasTypeWord(typeLine, ["Enchantment"])) keys.push("enchantment");
  if (hasTypeWord(typeLine, ["Planeswalker"])) keys.push("planeswalker");
  if (keys.length === 0 && !isLand(typeLine)) keys.push("other");
  return keys;
}

function matchesRevealKind(line: DeckLine, kind: "artifact" | "creature" | "nonland"): boolean {
  if (kind === "artifact") return hasTypeWord(line.typeLine, ["Artifact"]);
  if (kind === "creature") return isCreature(line.typeLine);
  return !isLand(line.typeLine);
}

/** Pluggable `mv_profile` analyzer for `get_deck include: ['mv_profile']`. */
export const mvProfileAnalyzer: DeckAnalyzer<"mv_profile", MvProfileAnalysis> = {
  name: "mv_profile",
  kind: "heuristic",
  requires: { features: true },
  analyze(context: DeckAnalysisContext): MvProfileAnalysis {
    const lines = context.overview.view.lines.filter((line) => isPlayed(line.board));
    const mainLines = lines.filter((line) => line.board === "main");
    const commanderLines = lines.filter((line) => line.board === "commander");
    const features = context.featuresByOracleId;

    const histogramByType: Record<string, Record<MvBucket, number>> = {};
    let sacFodderCount = 0;
    let tokenMakerCount = 0;
    let ltbValueCount = 0;
    let highMvPayoffCount = 0;

    const recursionCandidates: Array<{ name: string; mv: number }> = [];
    const seenRecursion = new Set<string>();

    for (const line of lines) {
      const bucket = bucketFor(line.manaValue);
      for (const typeKey of primaryHistogramTypes(line.typeLine)) {
        const hist = histogramByType[typeKey] ?? emptyHistogram();
        hist[bucket] += line.quantity;
        histogramByType[typeKey] = hist;
      }

      const artifactProfile = features?.get(line.oracleId)?.artifactProfile;
      if (artifactProfile?.isSacFodder) sacFodderCount += line.quantity;
      if (artifactProfile?.isTokenMaker) tokenMakerCount += line.quantity;
      if (artifactProfile?.hasLtbValue) ltbValueCount += line.quantity;

      const cardIsLand = isLand(line.typeLine);
      if (!cardIsLand && line.manaValue >= 5) {
        highMvPayoffCount += line.quantity;
      }
      if (
        line.board === "main" &&
        !cardIsLand &&
        (hasTypeWord(line.typeLine, ["Artifact"]) || isCreature(line.typeLine)) &&
        !seenRecursion.has(line.oracleId)
      ) {
        seenRecursion.add(line.oracleId);
        recursionCandidates.push({ name: line.name, mv: line.manaValue });
      }
    }

    recursionCandidates.sort(
      (left, right) => right.mv - left.mv || left.name.localeCompare(right.name),
    );
    const topRecursionTargets = recursionCandidates.slice(0, 5);

    // Analytic reveal-until hit rates using exact main-deck composition (excluding the caster itself).
    const totalMainCards = mainLines.reduce((sum, line) => sum + line.quantity, 0);
    const revealUntilRates: RevealUntilRate[] = [];
    for (const line of lines) {
      const kind = features?.get(line.oracleId)?.artifactProfile.revealUntilKind ?? null;
      if (kind === null) continue;
      const librarySize = Math.max(0, totalMainCards - (line.board === "main" ? 1 : 0));
      let matchingHits = 0;
      let highMvHits = 0;
      let landHits = 0;

      for (const candidate of mainLines) {
        const copies =
          candidate.oracleId === line.oracleId
            ? Math.max(0, candidate.quantity - 1)
            : candidate.quantity;
        if (copies === 0 || !matchesRevealKind(candidate, kind)) continue;
        matchingHits += copies;
        if (candidate.manaValue >= 5) highMvHits += copies;
        if (isLand(candidate.typeLine)) landHits += copies;
      }

      const expected =
        matchingHits > 0
          ? Math.round(((librarySize + 1) / (matchingHits + 1)) * 10) / 10
          : librarySize;
      revealUntilRates.push({
        card: line.name,
        targetKind: kind,
        matchingHits,
        librarySize,
        expectedCardsRevealed: expected,
        highMvHitPct: matchingHits > 0 ? Math.round((highMvHits / matchingHits) * 100) : 0,
        landHitPct: matchingHits > 0 ? Math.round((landHits / matchingHits) * 100) : 0,
      });
    }

    // Scaling mismatch flags: count-scaling cards in MV-scaling commander decks (and vice versa).
    const commanderScalesWithMv = commanderLines.some(
      (line) => features?.get(line.oracleId)?.artifactProfile.scalesWithManaValue === true,
    );
    const commanderScalesWithCount = commanderLines.some(
      (line) => features?.get(line.oracleId)?.artifactProfile.scalesWithCount === true,
    );

    const scalingFlags: ScalingFlag[] = [];
    const seenFlags = new Set<string>();
    for (const line of mainLines) {
      if (seenFlags.has(line.oracleId)) continue;
      const artifactProfile = features?.get(line.oracleId)?.artifactProfile;
      if (commanderScalesWithMv && artifactProfile?.scalesWithCount) {
        seenFlags.add(line.oracleId);
        scalingFlags.push({
          card: line.name,
          reason: "Scales with artifact count in a commander deck that scales with mana value.",
        });
      } else if (commanderScalesWithCount && artifactProfile?.scalesWithManaValue) {
        seenFlags.add(line.oracleId);
        scalingFlags.push({
          card: line.name,
          reason: "Scales with mana value in a commander deck that scales with artifact count.",
        });
      }
    }

    return {
      histogramByType,
      fodderVsPayoff: {
        sacFodderCount,
        tokenMakerCount,
        ltbValueCount,
        highMvPayoffCount,
      },
      revealUntilRates,
      topRecursionTargets,
      scalingFlags,
    };
  },
};
