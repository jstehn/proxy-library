import { describe, expect, it } from "vitest";
import type { CardFeatures } from "@/modules/catalog";
import { createAnalyzerRegistry, HEURISTIC_NOTE } from "./analyzer";
import { cardAdvantageAnalyzer } from "./card-advantage-analyzer";
import { mvProfileAnalyzer } from "./mv-profile-analyzer";
import { makeJovenChandlerFixture } from "../testing/joven-chandler-fixture";

function stubFeatures(overrides: Partial<CardFeatures> = {}): CardFeatures {
  return {
    featuresVersion: 12,
    tapMana: { isSource: false, amount: 0, requiresFiveLands: false },
    entersTapped: "never",
    landFetch: null,
    landMechanics: { repeatablePain: false, tappedOnTurnOne: false, untappedFetch: null },
    helpsOpponents: false,
    landCycles: [],
    roleTags: [],
    themes: [],
    leaderThemes: [],
    bracketFlags: [],
    signals: [],
    grants: [],
    signalIO: { makes: [], uses: [] },
    faces: [],
    feelBadCategories: [],
    cardAdvantage: { category: null, isRepeatable: false, weight: 0 },
    combatProfile: {
      evasion: [],
      grantsHaste: false,
      protection: [],
      grantsShroud: false,
      isEquipment: false,
    },
    rulesAnnotations: [],
    artifactProfile: {
      isSacFodder: false,
      isTokenMaker: false,
      hasLtbValue: false,
      scalesWithCount: false,
      scalesWithManaValue: false,
      revealUntilKind: null,
    },
    ...overrides,
  };
}

describe("mvProfileAnalyzer & cardAdvantageAnalyzer", () => {
  it("computes MV histogram, reveal-until hit rates, top-5 recursion targets, and scaling flags", () => {
    const fixture = makeJovenChandlerFixture();
    const features = new Map<string, CardFeatures>([
      [
        "oracle-joven-and-chandler",
        stubFeatures({
          artifactProfile: {
            isSacFodder: false,
            isTokenMaker: false,
            hasLtbValue: true,
            scalesWithCount: false,
            scalesWithManaValue: true,
            revealUntilKind: null,
          },
        }),
      ],
      [
        "oracle-audacious-reshapers",
        stubFeatures({
          artifactProfile: {
            isSacFodder: false,
            isTokenMaker: false,
            hasLtbValue: false,
            scalesWithCount: false,
            scalesWithManaValue: false,
            revealUntilKind: "artifact",
          },
        }),
      ],
      [
        "oracle-reckless-fireweaver",
        stubFeatures({
          artifactProfile: {
            isSacFodder: false,
            isTokenMaker: false,
            hasLtbValue: false,
            scalesWithCount: true,
            scalesWithManaValue: false,
            revealUntilKind: null,
          },
        }),
      ],
      [
        "oracle-ichor-wellspring",
        stubFeatures({
          artifactProfile: {
            isSacFodder: true,
            isTokenMaker: false,
            hasLtbValue: true,
            scalesWithCount: false,
            scalesWithManaValue: false,
            revealUntilKind: null,
          },
        }),
      ],
    ]);

    const registry = createAnalyzerRegistry([mvProfileAnalyzer]);
    const result = registry.runSelected(["mv_profile"], {
      overview: fixture.overview,
      profile: fixture.profile,
      featuresByOracleId: features,
    });

    expect(result.mv_profile.note).toBe(HEURISTIC_NOTE);
    const data = result.mv_profile.data as ReturnType<typeof mvProfileAnalyzer.analyze>;
    expect(data.histogramByType.artifact["8+"]).toBeGreaterThanOrEqual(3);
    expect(data.topRecursionTargets).toHaveLength(5);
    expect(data.topRecursionTargets[0]?.mv).toBe(9);
    expect(data.revealUntilRates).toHaveLength(1);
    expect(data.revealUntilRates[0]).toMatchObject({
      card: "Audacious Reshapers",
      targetKind: "artifact",
      librarySize: 98,
    });
    expect(data.revealUntilRates[0].landHitPct).toBeGreaterThan(0);
    expect(data.scalingFlags).toEqual([
      {
        card: "Reckless Fireweaver",
        reason: "Scales with artifact count in a commander deck that scales with mana value.",
      },
    ]);
  });

  it("classifies card advantage counts by default and returns names only when includeNames is true", () => {
    const fixture = makeJovenChandlerFixture();
    const features = new Map<string, CardFeatures>([
      [
        "oracle-trading-post",
        stubFeatures({ cardAdvantage: { category: "true_draw", isRepeatable: true, weight: 1 } }),
      ],
      [
        "oracle-dreamstone-hedron",
        stubFeatures({ cardAdvantage: { category: "true_draw", isRepeatable: false, weight: 1 } }),
      ],
      [
        "oracle-faithless-looting",
        stubFeatures({ cardAdvantage: { category: "filtering", isRepeatable: false, weight: 0 } }),
      ],
      [
        "oracle-daretti-scrap-savant",
        stubFeatures({ cardAdvantage: { category: "recursion", isRepeatable: true, weight: 0 } }),
      ],
      [
        "oracle-hellkite-tyrant",
        stubFeatures({ cardAdvantage: { category: "theft", isRepeatable: true, weight: 0 } }),
      ],
      [
        "oracle-mind-stone",
        stubFeatures({ cardAdvantage: { category: "may_draw", isRepeatable: false, weight: 0.5 } }),
      ],
    ]);

    const registry = createAnalyzerRegistry([cardAdvantageAnalyzer]);
    const compact = registry.runSelected(["card_advantage"], {
      overview: fixture.overview,
      profile: fixture.profile,
      featuresByOracleId: features,
    });

    expect(compact.card_advantage.note).toBe(HEURISTIC_NOTE);
    const data = compact.card_advantage.data as ReturnType<typeof cardAdvantageAnalyzer.analyze>;
    expect(data.counts).toEqual({
      trueRepeatable: 1,
      trueBurst: 1,
      mayDraw: 1,
      filtering: 1,
      recursion: 1,
      theft: 1,
    });
    expect(data.effectiveTrueSources).toBe(2.5);
    expect(data.target).toBe(10);
    expect(data.cards).toBeUndefined();

    const detailed = registry.runSelected(["card_advantage"], {
      overview: fixture.overview,
      profile: fixture.profile,
      featuresByOracleId: features,
      options: { includeNames: true },
    });
    const detailedData = detailed.card_advantage.data as ReturnType<
      typeof cardAdvantageAnalyzer.analyze
    >;
    expect(detailedData.cards?.trueRepeatable).toEqual(["Trading Post"]);
  });
});
