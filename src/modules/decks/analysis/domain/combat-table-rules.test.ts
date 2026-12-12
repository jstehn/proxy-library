import { describe, expect, it } from "vitest";
import type { CardFeatures } from "@/modules/catalog";
import { createAnalyzerRegistry, HEURISTIC_NOTE } from "./analyzer";
import { combatAnalyzer } from "./combat-analyzer";
import { rulesNotesAnalyzer } from "./rules-notes-analyzer";
import { MAX_TABLE_NOTES_WORDS, tableNotesAnalyzer } from "./table-notes-analyzer";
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

describe("combat, table_notes, and rules_notes analyzers", () => {
  it("reports combat evasion, haste, protection, and shroud-vs-equip anti-synergies", () => {
    const fixture = makeJovenChandlerFixture();
    const features = new Map<string, CardFeatures>([
      [
        "oracle-lightning-greaves",
        stubFeatures({
          combatProfile: {
            evasion: [],
            grantsHaste: true,
            protection: ["shroud"],
            grantsShroud: true,
            isEquipment: true,
          },
        }),
      ],
      [
        "oracle-whispersilk-cloak",
        stubFeatures({
          combatProfile: {
            evasion: ["unblockable"],
            grantsHaste: false,
            protection: ["shroud"],
            grantsShroud: true,
            isEquipment: true,
          },
        }),
      ],
      [
        "oracle-shadowspear",
        stubFeatures({
          combatProfile: {
            evasion: ["trample"],
            grantsHaste: false,
            protection: [],
            grantsShroud: false,
            isEquipment: true,
          },
        }),
      ],
      [
        "oracle-command-beacon",
        stubFeatures({
          combatProfile: {
            evasion: [],
            grantsHaste: false,
            protection: ["recast_rescue"],
            grantsShroud: false,
            isEquipment: false,
          },
        }),
      ],
    ]);

    const registry = createAnalyzerRegistry([combatAnalyzer]);
    const output = registry.runSelected(["combat"], {
      overview: fixture.overview,
      profile: fixture.profile,
      featuresByOracleId: features,
    });

    expect(output.combat.note).toBe(HEURISTIC_NOTE);
    const data = output.combat.data as ReturnType<typeof combatAnalyzer.analyze>;
    expect(data.evasion.cards).toEqual(["Whispersilk Cloak", "Shadowspear"]);
    expect(data.haste.cards).toEqual(["Lightning Greaves"]);
    expect(data.protection.cards).toEqual([
      "Lightning Greaves",
      "Whispersilk Cloak",
      "Command Beacon",
    ]);
    expect(data.antiSynergies.some((line) => line.includes("Lightning Greaves"))).toBe(true);
  });

  it("produces a <= 120-word table disclosure with bracket, combos, feel-bad, and slow-turn cards", () => {
    const fixture = makeJovenChandlerFixture();
    const features = new Map<string, CardFeatures>([
      ["oracle-blood-moon", stubFeatures({ feelBadCategories: ["mass_land_destruction"] })],
      ["oracle-senseis-divining-top", stubFeatures({ feelBadCategories: ["slow_turn"] })],
    ]);

    const registry = createAnalyzerRegistry([tableNotesAnalyzer]);
    const output = registry.runSelected(["table_notes"], {
      overview: fixture.overview,
      profile: fixture.profile,
      featuresByOracleId: features,
    });

    expect(output.table_notes.note).toBe(HEURISTIC_NOTE);
    const data = output.table_notes.data as ReturnType<typeof tableNotesAnalyzer.analyze>;
    expect(data.wordCount).toBeLessThanOrEqual(MAX_TABLE_NOTES_WORDS);
    expect(data.disclosure).toContain("Bracket");
    expect(data.disclosure).toContain("Goblin Welder + Spine of Ish Sah + Krark-Clan Ironworks");
    expect(data.disclosure).toContain("Blood Moon");
    expect(data.disclosure).toContain("Sensei's Divining Top");
  });

  it("emits one-line rules notes only for interacting cards actually present in the deck", () => {
    const fixture = makeJovenChandlerFixture();
    const features = new Map<string, CardFeatures>([
      ["oracle-ruby-medallion", stubFeatures({ rulesAnnotations: ["spell_only_cost_reducer"] })],
      ["oracle-feldon-of-the-third-path", stubFeatures({ rulesAnnotations: ["token_copy_maker"] })],
      ["oracle-scrap-welder", stubFeatures({ rulesAnnotations: ["strictly_less_mv_target"] })],
      ["oracle-goblin-welder", stubFeatures({ rulesAnnotations: ["same_player_swap"] })],
      ["oracle-scrapwork-mutt", stubFeatures({ rulesAnnotations: ["exile_after_recursion"] })],
      [
        "oracle-lightning-greaves",
        stubFeatures({
          rulesAnnotations: ["shroud_blocks_equip"],
          combatProfile: {
            evasion: [],
            grantsHaste: true,
            protection: ["shroud"],
            grantsShroud: true,
            isEquipment: true,
          },
        }),
      ],
      [
        "oracle-shadowspear",
        stubFeatures({
          combatProfile: {
            evasion: ["trample"],
            grantsHaste: false,
            protection: [],
            grantsShroud: false,
            isEquipment: true,
          },
        }),
      ],
    ]);

    const registry = createAnalyzerRegistry([rulesNotesAnalyzer]);
    const output = registry.runSelected(["rules_notes"], {
      overview: fixture.overview,
      profile: fixture.profile,
      featuresByOracleId: features,
    });

    expect(output.rules_notes.note).toBe(HEURISTIC_NOTE);
    const data = output.rules_notes.data as ReturnType<typeof rulesNotesAnalyzer.analyze>;
    expect(data.notes).toHaveLength(6);
    expect(data.notes.some((note) => note.includes("Ruby Medallion"))).toBe(true);
    expect(data.notes.some((note) => note.includes("Feldon of the Third Path"))).toBe(true);
    expect(data.notes.some((note) => note.includes("Scrap Welder"))).toBe(true);
    expect(data.notes.some((note) => note.includes("Goblin Welder"))).toBe(true);
    expect(data.notes.some((note) => note.includes("Scrapwork Mutt"))).toBe(true);
    expect(data.notes.some((note) => note.includes("Lightning Greaves"))).toBe(true);
  });

  it("includes 3-card combos in table_notes when passed via context.combos", () => {
    const fixture = makeJovenChandlerFixture();
    const registry = createAnalyzerRegistry([tableNotesAnalyzer]);
    const output = registry.runSelected(["table_notes"], {
      overview: fixture.overview,
      profile: { ...fixture.profile, declaredCombos: [] },
      combos: [
        {
          id: "combo-top-forge-foundry",
          cards: ["Sensei's Divining Top", "Mystic Forge", "Foundry Inspector"],
          produces: ["Infinite card draw"],
        },
      ],
    });
    const data = output.table_notes.data as ReturnType<typeof tableNotesAnalyzer.analyze>;
    expect(data.disclosure).toContain("Sensei's Divining Top + Mystic Forge + Foundry Inspector");
    expect(data.wordCount).toBeLessThanOrEqual(MAX_TABLE_NOTES_WORDS);
  });
});
