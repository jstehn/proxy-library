import { describe, expect, it } from "vitest";
import type { CardFeatures, FeelBadCategory } from "@/modules/catalog";
import { createAnalyzerRegistry, HEURISTIC_NOTE } from "./analyzer";
import { computeSaltDelta, saltAnalyzer } from "./salt-analyzer";
import { makeJovenChandlerFixture } from "../testing/joven-chandler-fixture";

function stubFeatures(feelBadCategories: readonly FeelBadCategory[]): CardFeatures {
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
    feelBadCategories,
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
  };
}

function buildFixtureFeatures(): ReadonlyMap<string, CardFeatures> {
  return new Map<string, CardFeatures>([
    ["oracle-blood-moon", stubFeatures(["mass_land_destruction"])],
    ["oracle-vandalblast", stubFeatures(["mass_artifact_destruction"])],
    ["oracle-hellkite-tyrant", stubFeatures(["theft"])],
    ["oracle-senseis-divining-top", stubFeatures(["slow_turn"])],
  ]);
}

describe("saltAnalyzer", () => {
  it("computes average salt, top 10, Top 100 matches, feel-bad counts, and compact one-line summary", () => {
    const fixture = makeJovenChandlerFixture();
    const registry = createAnalyzerRegistry([saltAnalyzer]);
    const featuresByOracleId = buildFixtureFeatures();

    const output = registry.runSelected(["salt"], {
      overview: fixture.overview,
      profile: fixture.profile,
      featuresByOracleId,
      saltByOracleId: fixture.saltByOracleId,
      saltTop100: fixture.saltTop100,
    });

    expect(output.salt.note).toBe(HEURISTIC_NOTE);
    const data = output.salt.data as ReturnType<typeof saltAnalyzer.analyze>;
    expect(data.totalCards).toBe(100);
    expect(data.scoredCards).toBe(100);
    expect(data.top10[0]).toEqual({ name: "Blood Moon", salt: 2.38 });
    expect(data.inTop100).toEqual([{ name: "Blood Moon", salt: 2.38, rank: 28 }]);
    expect(data.top100Threshold).toBe(1.92);
    expect(data.feelBadCounts).toEqual({
      mass_land_destruction: 1,
      mass_artifact_destruction: 1,
      theft: 1,
      slow_turn: 1,
    });
    expect(data.feelBadCards).toBeUndefined();
    expect(data.summary).toContain("Blood Moon (2.38)");
    expect(data.summary).toContain("MLD 1");
  });

  it("computes salt delta for edit_deck previews and ignores metadata-only changes", () => {
    const fixture = makeJovenChandlerFixture();
    const withoutBloodMoon = fixture.view.lines.filter((line) => line.name !== "Blood Moon");

    const metaOnly = computeSaltDelta(
      fixture.view.lines,
      fixture.view.lines,
      [{ oracleId: "oracle-sol-ring", name: "Sol Ring", beforeQuantity: 1, afterQuantity: 1 }],
      fixture.saltByOracleId,
    );
    expect(metaOnly).toBeNull();

    const cutBloodMoon = computeSaltDelta(
      fixture.view.lines,
      withoutBloodMoon,
      [{ oracleId: "oracle-blood-moon", name: "Blood Moon", beforeQuantity: 1, afterQuantity: 0 }],
      fixture.saltByOracleId,
    );
    expect(cutBloodMoon).not.toBeNull();
    expect(cutBloodMoon?.delta).toBeLessThan(0);
    expect(cutBloodMoon?.changes).toEqual([{ card: "Blood Moon", action: "cut", salt: 2.38 }]);
  });
});
