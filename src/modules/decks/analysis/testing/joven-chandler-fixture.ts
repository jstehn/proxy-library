// 100-card Joven and Chandler mono-red artifact Commander fixture deck (design doc 80 §10).
// Network-free fixture exercising salt, buylist, MV profile, card advantage, combat, table notes, and rules notes.
import type { CardSalt, Color, SaltTop100Snapshot } from "@/modules/catalog";
import {
  bracketReport,
  DeckId,
  deckStats,
  EMPTY_DECK_PROFILE,
  listAndFingerprint,
  problemsOfLines,
  type CardRules,
  type DeckLine,
  type DeckPlan,
  type DeckView,
} from "@/modules/decks/core/client";
import type { DeckOverview } from "@/modules/decks/overview";
import { UserId } from "@/shared/kernel";

import { JOVEN_CHANDLER_NAMED_CARDS, type CardSpec } from "./joven-chandler-cards";

const NOW = new Date("2026-12-11T00:00:00Z");

const JOVEN_CHANDLER_CARDS: readonly CardSpec[] = [
  ...JOVEN_CHANDLER_NAMED_CARDS,
  // Fill remaining slots with diverse mono-red artifacts/spells + Mountains to reach exactly 100 played cards
  ...Array.from({ length: 32 }, (_, index): CardSpec => {
    const num = index + 1;
    const mv = (index % 5) + 1;
    return {
      name: `Red Artifact Filler ${num}`,
      manaValue: mv,
      manaCost: `{${mv}}`,
      typeLine: index % 2 === 0 ? "Artifact" : "Artifact Creature — Construct",
      text: "When this artifact is put into a graveyard from the battlefield, scry 1.",
      heading: mv <= 2 ? "Fodder" : "Utility",
      priceCents: 50,
      owned: 1,
      ownedReal: 0,
      salt: 0.1,
    };
  }),
  // 32 Mountains (36 lands total + 63 nonlands + 1 commander = 100 cards)
  {
    name: "Mountain",
    quantity: 32,
    manaValue: 0,
    manaCost: "",
    typeLine: "Basic Land — Mountain",
    text: "({T}: Add {R}.)",
    heading: "Lands",
    producedMana: ["R"],
    priceCents: 5,
    owned: 40,
    ownedReal: 20,
    salt: 0.01,
    isBasicLand: true,
  },
];

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/[\s-]+/g, "-");
}

function buildLine(spec: CardSpec, index: number): DeckLine {
  const slug = slugify(spec.name);
  const quantity = spec.quantity ?? 1;
  const priceCents = spec.priceCents ?? 100;
  return {
    board: spec.board ?? "main",
    quantity,
    oracleId: `oracle-${slug}`,
    printingId: `print-${slug}-${index}`,
    name: spec.name,
    typeLine: spec.typeLine,
    manaValue: spec.manaValue,
    manaCost: spec.manaCost,
    text: spec.text,
    finish: "nonfoil",
    pinnedPrintingId: null,
    pinnedFinish: null,
    heading: spec.heading ?? null,
    note: spec.note ?? null,
    tags: spec.tags ?? [],
    role: null,
    pinned: false,
    producedMana: [...(spec.producedMana ?? [])],
    roles: spec.roles ?? [],
    themes: ["artifacts"],
    leaderThemes: spec.board === "commander" ? ["artifacts"] : [],
    isGameChanger: spec.isGameChanger ?? false,
    bracketFlags: spec.bracketFlags ?? [],
    signals: { makes: [], uses: [] },
    priceCents,
    cheapestPriceCents: priceCents,
    setCode: "tst",
    collectorNumber: String(index + 1),
    rarity: "rare",
    keywords: [...(spec.keywords ?? [])],
    edhrecRank: 500 + index,
    owned: spec.owned ?? 1,
    ownedReal: spec.ownedReal ?? 0,
    isBasicLand: spec.isBasicLand ?? false,
    otherDecks: [],
    free: spec.owned ?? 1,
  };
}

export type JovenChandlerFixture = Readonly<{
  view: DeckView;
  overview: DeckOverview;
  profile: DeckPlan;
  saltByOracleId: ReadonlyMap<string, CardSalt>;
  saltTop100: SaltTop100Snapshot;
}>;

/** Build the 100-card Joven and Chandler fixture deck and faked EDHREC salt data. */
export function makeJovenChandlerFixture(): JovenChandlerFixture {
  const lines = JOVEN_CHANDLER_CARDS.map((spec, index) => buildLine(spec, index));
  const rules: Record<string, CardRules> = {};

  const saltByOracleId = new Map<string, CardSalt>();
  for (let i = 0; i < JOVEN_CHANDLER_CARDS.length; i += 1) {
    const spec = JOVEN_CHANDLER_CARDS[i];
    const line = lines[i];
    const colorIdentity: Color[] =
      spec.manaCost.includes("{R}") || spec.producedMana?.includes("R") ? ["R"] : [];
    rules[line.oracleId] = {
      name: spec.name,
      typeLine: spec.typeLine,
      text: spec.text,
      legalities: { commander: "legal" },
      colorIdentity,
      isBasicLand: spec.isBasicLand ?? false,
      hasPowerToughness: spec.typeLine.includes("Creature"),
    };
    saltByOracleId.set(line.oracleId, {
      oracleId: line.oracleId,
      cardName: spec.name,
      slug: slugify(spec.name),
      salt: spec.salt ?? 0.2,
      fetchedAt: NOW,
    });
  }

  const profile: DeckPlan = {
    ...EMPTY_DECK_PROFILE,
    plan: "Sacrifice and recur high-MV artifacts to grow Joven and Chandler.",
    landTarget: 36,
    roleTargets: { ramp: 10, draw: 10, removal: 8, wipe: 3 },
    keyCards: [
      { cardName: "Goblin Welder", reason: "Primary artifact cheat engine" },
      { cardName: "Daretti, Scrap Savant", reason: "Loot and recur high-MV artifacts" },
    ],
    winCons: ["Commander damage with Joven and Chandler", "Bosh, Iron Golem artifact fling"],
    declaredCombos: ["Goblin Welder + Spine of Ish Sah + Krark-Clan Ironworks"],
  };

  const view: DeckView = {
    deck: {
      id: DeckId.of(80),
      ownerId: UserId.of("user-fixture"),
      name: "Joven & Chandler Artifacts",
      format: "commander",
      usesRealCards: true,
      strictOwnership: false,
      targetBracket: 3,
      grouping: "custom",
      headings: [
        "Commander",
        "Ramp",
        "Card Advantage",
        "Filtering",
        "Recursion",
        "Cheat Engines",
        "Fodder",
        "Payoffs",
        "Protection",
        "Interaction",
        "Utility",
        "Lands",
      ],
      entries: lines.map((line) => ({
        oracleId: line.oracleId,
        board: line.board,
        quantity: line.quantity,
        printingId: null,
        finish: line.pinnedFinish,
        heading: line.heading,
        note: line.note,
        tags: line.tags ?? [],
        role: line.role ?? null,
        pinned: line.pinned ?? false,
      })),
    },
    lines,
    rules,
  };

  const stats = deckStats(lines);
  const problems = problemsOfLines(view.deck.format, lines, rules);
  const bracket = bracketReport(view, []);
  const overview: DeckOverview = {
    view,
    stats,
    problems,
    bracket,
    combos: [],
    ...listAndFingerprint(view),
    profile: {
      deckId: view.deck.id,
      deckName: view.deck.name,
      format: view.deck.format,
      profile,
      primer:
        "## Game Plan\nUse [[Goblin Welder]] and [[Daretti, Scrap Savant]] to cheat [[Portal to Phyrexia]].",
    },
  };

  const saltTop100: SaltTop100Snapshot = {
    threshold: 1.92,
    fetchedAt: NOW,
    entries: [
      { rank: 1, cardName: "Stasis", slug: "stasis", oracleId: "oracle-stasis", salt: 3.12 },
      {
        rank: 28,
        cardName: "Blood Moon",
        slug: "blood-moon",
        oracleId: "oracle-blood-moon",
        salt: 2.38,
      },
      {
        rank: 100,
        cardName: "Winter Orb",
        slug: "winter-orb",
        oracleId: "oracle-winter-orb",
        salt: 1.92,
      },
    ],
  };

  return { view, overview, profile, saltByOracleId, saltTop100 };
}
