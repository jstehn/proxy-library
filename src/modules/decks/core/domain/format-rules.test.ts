import { describe, expect, it } from "vitest";
import { FORMATS } from "./deck";
import { FORMAT_RULES, formatRules } from "./format-rules";

// What each format answered before the rules moved into one table (refactor P10, step A2): every
// answer below was recorded from the scattered checks it replaced.

const SIXTY_CARD_TARGETS = { ramp: 4, draw: 7, removal: 7, wipe: 0 };
const CONSTRUCTED = [
  "standard",
  "pioneer",
  "modern",
  "legacy",
  "vintage",
  "pauper",
  "historic",
] as const;
const COMMAND_ZONE_FORMATS = ["commander", "brawl", "oathbreaker"] as const;

describe("formatRules", () => {
  it("fills in every format", () => {
    expect(Object.keys(FORMAT_RULES).sort()).toEqual([...FORMATS].sort());
  });

  it("sizes decks: 100 exact in Commander/Brawl, 60 exact in Oathbreaker, 40 in Limited, 60+ elsewhere", () => {
    expect(formatRules("commander").deckSize).toEqual({ cards: 100, exact: true });
    expect(formatRules("brawl").deckSize).toEqual({ cards: 100, exact: true });
    expect(formatRules("oathbreaker").deckSize).toEqual({ cards: 60, exact: true });
    expect(formatRules("limited").deckSize).toEqual({ cards: 40, exact: false });
    for (const format of [...CONSTRUCTED, "casual"] as const) {
      expect(formatRules(format).deckSize).toEqual({ cards: 60, exact: false });
    }
    expect(
      ["commander", "brawl", "oathbreaker", "limited", "casual"].map(
        (format) => formatRules(format).suggestedLands,
      ),
    ).toEqual([37, 37, 24, 17, 24]);
  });

  it("limits copies and sideboards", () => {
    expect(FORMATS.map((format) => formatRules(format).copyLimit)).toEqual([
      null, // casual
      4,
      4,
      4,
      4,
      4,
      4,
      4, // historic
      1, // commander
      1, // brawl
      1, // oathbreaker
      null, // limited
    ]);
    expect(FORMATS.map((format) => formatRules(format).plannedCopyLimit)).toEqual([
      4, 4, 4, 4, 4, 4, 4, 4, 1, 1, 1, 4,
    ]);
    expect(formatRules("limited").buildsFromOwnedPool).toBe(true);
    expect(FORMATS.filter((format) => formatRules(format).buildsFromOwnedPool)).toEqual([
      "limited",
    ]);
    for (const format of CONSTRUCTED) expect(formatRules(format).sideboardSize).toBe(15);
    for (const format of ["casual", ...COMMAND_ZONE_FORMATS, "limited"] as const) {
      expect(formatRules(format).sideboardSize).toBeNull();
    }
  });

  it("gives command-zone formats their rules, and brackets to Commander only", () => {
    const matching = (ask: (format: (typeof FORMATS)[number]) => boolean) => FORMATS.filter(ask);
    expect(matching((format) => formatRules(format).hasCommandZone)).toEqual([
      ...COMMAND_ZONE_FORMATS,
    ]);
    expect(matching((format) => formatRules(format).usesColorIdentity)).toEqual([
      ...COMMAND_ZONE_FORMATS,
    ]);
    expect(matching((format) => formatRules(format).bracketsApply)).toEqual(["commander"]);
    expect(matching((format) => formatRules(format).freeFirstMulligan)).toEqual([
      ...COMMAND_ZONE_FORMATS,
    ]);
    expect(formatRules("commander").commandZoneKind).toBe("commander");
    expect(formatRules("brawl").commandZoneKind).toBe("brawl");
    expect(formatRules("oathbreaker").commandZoneKind).toBe("oathbreaker");
    for (const format of [...CONSTRUCTED, "casual", "limited"] as const) {
      expect(formatRules(format).commandZoneKind).toBe("none");
    }
  });

  it("checks legality in constructed and command-zone formats only", () => {
    expect(FORMATS.filter((format) => !formatRules(format).legalityChecked)).toEqual([
      "casual",
      "limited",
    ]);
    expect(FORMATS.filter((format) => formatRules(format).reportsShortDeck)).toEqual([
      ...CONSTRUCTED,
      ...COMMAND_ZONE_FORMATS,
      "limited",
    ]);
    expect(FORMATS.filter((format) => formatRules(format).conspiraciesLeaveDeck)).toEqual([
      "limited",
    ]);
  });

  it("has role targets in command-zone and 60-card formats, and none in Limited", () => {
    expect(formatRules("commander").roleTargets).toEqual({
      ramp: 10,
      draw: 10,
      removal: 8,
      wipe: 3,
    });
    expect(formatRules("brawl").roleTargets).toEqual({
      ramp: 10,
      draw: 10,
      removal: 8,
      wipe: 3,
    });
    expect(formatRules("oathbreaker").roleTargets).toEqual(SIXTY_CARD_TARGETS);
    for (const format of [...CONSTRUCTED, "casual"] as const) {
      expect(formatRules(format).roleTargets).toEqual(SIXTY_CARD_TARGETS);
    }
    // Removal is the one sourced guide: it stays inside the researched 4-8 range (decks-core.md).
    for (const format of [...CONSTRUCTED, "casual"] as const) {
      const { removal } = formatRules(format).roleTargets ?? { removal: 0 };
      expect(removal).toBeGreaterThanOrEqual(4);
      expect(removal).toBeLessThanOrEqual(8);
    }
    expect(formatRules("limited").roleTargets).toBeNull();
    expect(formatRules("commander").roleGuideName).toBe("Commander");
    expect(formatRules("brawl").roleGuideName).toBe("Brawl");
    expect(formatRules("oathbreaker").roleGuideName).toBe("Oathbreaker");
    expect(formatRules("modern").roleGuideName).toBe("60-card");
  });

  it("guides curves", () => {
    expect(FORMATS.map((format) => formatRules(format).curveGuide)).toEqual([
      3.0, 3.0, 3.0, 3.0, 3.0, 3.0, 3.0, 3.0, 3.3, 3.3, 3.0, 3.0,
    ]);
    expect(FORMATS.map((format) => formatRules(format).optimizerTargetManaValue)).toEqual([
      2.4, 2.4, 2.4, 2.4, 2.4, 2.4, 2.4, 2.4, 3.1, 3.1, 2.6, 2.4,
    ]);
    expect(FORMATS.map((format) => formatRules(format).roleSlotSaturation)).toEqual([
      12, 12, 12, 12, 12, 12, 12, 12, 20, 20, 12, 12,
    ]);
    expect(FORMATS.filter((format) => !formatRules(format).landTargetFollowsCurve)).toEqual([
      "limited",
    ]);
  });

  it("offers the draft button and the 60-card legality list where they make sense", () => {
    expect(FORMATS.filter((format) => !formatRules(format).canDraftDeck)).toEqual(["limited"]);
    expect(FORMATS.filter((format) => formatRules(format).hasConstructedVariants)).toEqual([
      "casual",
      ...CONSTRUCTED,
    ]);
  });

  it("treats a name that is not a format like Casual", () => {
    expect(formatRules("not-a-format")).toBe(FORMAT_RULES.casual);
    expect(formatRules("")).toBe(FORMAT_RULES.casual);
  });
});
