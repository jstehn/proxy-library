// Pluggable card-advantage analyzer (design doc 80 §4.3 #5).
import { isPlayed } from "@/modules/decks/core/client";
import type { DeckAnalysisContext, DeckAnalyzer } from "./analyzer";

export type CardAdvantageCounts = Readonly<{
  trueRepeatable: number;
  trueBurst: number;
  mayDraw: number;
  filtering: number;
  recursion: number;
  theft: number;
}>;

export type CardAdvantageCards = Readonly<{
  trueRepeatable: readonly string[];
  trueBurst: readonly string[];
  mayDraw: readonly string[];
  filtering: readonly string[];
  recursion: readonly string[];
  theft: readonly string[];
}>;

export type CardAdvantageAnalysis = Readonly<{
  counts: CardAdvantageCounts;
  /** True repeatable + true burst + 0.5 * mayDraw (filtering excluded). */
  effectiveTrueSources: number;
  target: number;
  deltaFromTarget: number;
  guideNote: string;
  /** Card names per bucket, included only when `includeNames: true`. */
  cards?: CardAdvantageCards;
}>;

const DEFAULT_DRAW_TARGET = 10;
const GUIDE_NOTE =
  "Guides commonly recommend 10-12 true card-advantage sources (filtering/looting does not count; 'may draw' riders count as 0.5).";

/** Pluggable `card_advantage` analyzer for `get_deck include: ['card_advantage']`. */
export const cardAdvantageAnalyzer: DeckAnalyzer<"card_advantage", CardAdvantageAnalysis> = {
  name: "card_advantage",
  kind: "heuristic",
  requires: { features: true },
  analyze(context: DeckAnalysisContext): CardAdvantageAnalysis {
    const lines = context.overview.view.lines.filter((line) => isPlayed(line.board));
    const features = context.featuresByOracleId;

    const trueRepeatable: string[] = [];
    const trueBurst: string[] = [];
    const mayDraw: string[] = [];
    const filtering: string[] = [];
    const recursion: string[] = [];
    const theft: string[] = [];

    const seen = new Set<string>();
    for (const line of lines) {
      if (seen.has(line.oracleId)) continue;
      seen.add(line.oracleId);
      const profile = features?.get(line.oracleId)?.cardAdvantage;
      if (!profile || profile.category === null) continue;

      switch (profile.category) {
        case "true_draw":
          if (profile.isRepeatable) {
            trueRepeatable.push(line.name);
          } else {
            trueBurst.push(line.name);
          }
          break;
        case "may_draw":
          mayDraw.push(line.name);
          break;
        case "filtering":
          filtering.push(line.name);
          break;
        case "recursion":
          recursion.push(line.name);
          break;
        case "theft":
          theft.push(line.name);
          break;
      }
    }

    const effectiveTrueSources =
      Math.round((trueRepeatable.length + trueBurst.length + mayDraw.length * 0.5) * 10) / 10;
    const target = context.profile?.roleTargets?.draw ?? DEFAULT_DRAW_TARGET;
    const deltaFromTarget = Math.round((effectiveTrueSources - target) * 10) / 10;

    return {
      counts: {
        trueRepeatable: trueRepeatable.length,
        trueBurst: trueBurst.length,
        mayDraw: mayDraw.length,
        filtering: filtering.length,
        recursion: recursion.length,
        theft: theft.length,
      },
      effectiveTrueSources,
      target,
      deltaFromTarget,
      guideNote: GUIDE_NOTE,
      ...(context.options?.includeNames === true
        ? {
            cards: {
              trueRepeatable,
              trueBurst,
              mayDraw,
              filtering,
              recursion,
              theft,
            },
          }
        : {}),
    };
  },
};
