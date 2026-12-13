import { DeckId, type DeckLine, type DeckView } from "@/modules/decks/core/client";
import { UserId } from "@/shared/kernel";

/** Builds a valid DeckLine with sensible defaults for deck guide tests. */
export function testDeckLine(overrides: Partial<DeckLine> & { name: string }): DeckLine {
  const slug = overrides.name.toLowerCase().replace(/\s+/g, "-");
  return {
    oracleId: `oracle-${slug}`,
    printingId: `print-${slug}`,
    quantity: 1,
    board: "main",
    manaCost: "{1}{U}",
    manaValue: 2,
    typeLine: "Instant",
    text: "",
    finish: "nonfoil",
    pinnedPrintingId: null,
    pinnedFinish: null,
    heading: null,
    note: null,
    producedMana: [],
    roles: [],
    themes: [],
    leaderThemes: [],
    isGameChanger: false,
    bracketFlags: [],
    signals: { makes: [], uses: [] },
    priceCents: 100,
    cheapestPriceCents: overrides.cheapestPriceCents ?? overrides.priceCents ?? 100,
    setCode: "m21",
    collectorNumber: "1",
    rarity: "common",
    keywords: [],
    edhrecRank: null,
    owned: 1,
    ownedReal: 0,
    isBasicLand: false,
    otherDecks: [],
    free: 1,
    ...overrides,
  };
}

/** Builds a valid DeckView for deck guide use-case tests. */
export function testDeckView(
  lines: DeckLine[],
  overrides: Partial<DeckView["deck"]> = {},
): DeckView {
  return {
    deck: {
      id: DeckId.of(42),
      ownerId: UserId.of("owner-1"),
      name: "Burn",
      format: "modern",
      usesRealCards: false,
      strictOwnership: false,
      targetBracket: null,
      grouping: "custom",
      headings: ["Burn Spells"],
      entries: [],
      ...overrides,
    },
    lines,
    rules: {},
  };
}
