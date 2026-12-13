import { describe, expect, it, vi } from "vitest";
import { DeckId } from "@/modules/decks/core/client";
import { UserId } from "@/shared/kernel";
import { castCurvesOf, makeDrawSample, type CastDeckView, type CastLine } from "./draw-sample";

function line(overrides: Partial<CastLine> & { name: string }): CastLine {
  return {
    oracleId: overrides.name,
    printingId: overrides.name,
    board: "main",
    quantity: 1,
    typeLine: "Creature — Bear",
    manaValue: 2,
    manaCost: "{1}{G}",
    keywords: [],
    roles: [],
    producedMana: [],
    ...overrides,
  };
}

function partnerDeck(): CastDeckView {
  return {
    deck: {
      id: DeckId.of(42),
      ownerId: UserId.of("user-1"),
      name: "Tana & Ardenn",
      format: "commander",
      targetBracket: 3,
      usesRealCards: false,
      strictOwnership: false,
      grouping: "type",
      headings: [],
      entries: [],
    },
    lines: [
      line({
        name: "Ardenn, Intrepid Archaeologist",
        board: "commander",
        manaValue: 3,
        manaCost: "{2}{W}",
      }),
      line({
        name: "Tana, the Bloodsower",
        board: "commander",
        manaValue: 4,
        manaCost: "{2}{R}{G}",
      }),
      line({
        name: "Plains",
        quantity: 12,
        typeLine: "Basic Land — Plains",
        manaValue: 0,
        manaCost: null,
        producedMana: ["W"],
      }),
      line({
        name: "Mountain",
        quantity: 12,
        typeLine: "Basic Land — Mountain",
        manaValue: 0,
        manaCost: null,
        producedMana: ["R"],
      }),
      line({
        name: "Forest",
        quantity: 13,
        typeLine: "Basic Land — Forest",
        manaValue: 0,
        manaCost: null,
        producedMana: ["G"],
      }),
      line({ name: "Grizzly Bears", quantity: 61, manaValue: 2, manaCost: "{1}{G}" }),
    ],
    rules: {},
  };
}

describe("makeDrawSample", () => {
  it("expands 'commander' to both partner commanders and only reads deckView once", async () => {
    const deckView = vi.fn(async () => partnerDeck());
    const profile = vi.fn(async () => null);
    const { drawSample } = makeDrawSample({
      deckView,
      profile,
      clock: { now: () => new Date("2026-01-01T00:00:00Z") },
    });

    const result = await drawSample({
      userId: UserId.of("user-1"),
      deckId: 42,
      hands: 1,
      drawNext: 3,
      trials: 200,
      cast: ["commander"],
      seed: "partner-test",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.cast?.cards.map((c) => c.card)).toEqual([
      "Ardenn, Intrepid Archaeologist",
      "Tana, the Bloodsower",
    ]);
    expect(deckView).toHaveBeenCalledTimes(1);
    expect(profile).toHaveBeenCalledTimes(1);
  });

  it("memoizes castCurvesOf for unchanged decks and invalidates when deck lines change", () => {
    const deck = partnerDeck();
    const request = {
      cards: ["commander"],
      onTheDraw: false,
      lastTurn: 6,
      runs: 100,
      seed: "cache-test",
    };

    const first = castCurvesOf(deck, null, request);
    const second = castCurvesOf(partnerDeck(), null, request);
    expect(second).toBe(first);

    const changedDeck: CastDeckView = {
      ...deck,
      lines: deck.lines.map((entry, index) =>
        index === deck.lines.length - 1 ? { ...entry, quantity: entry.quantity - 1 } : entry,
      ),
    };
    const third = castCurvesOf(changedDeck, null, request);
    expect(third).not.toBe(first);
  });

  it("ignores sideboard cards when resolving cast-by-turn targets", () => {
    const base = partnerDeck();
    const deckWithSideboard: CastDeckView = {
      ...base,
      lines: [
        ...base.lines,
        {
          oracleId: "side-only",
          printingId: "side-only",
          board: "side",
          quantity: 1,
          name: "Rest in Peace",
          typeLine: "Enchantment",
          manaValue: 2,
          manaCost: "{1}{W}",
          keywords: [],
          roles: [],
          producedMana: [],
        },
      ],
    };
    const result = castCurvesOf(deckWithSideboard, null, {
      cards: ["Rest in Peace"],
      onTheDraw: false,
      lastTurn: 6,
      runs: 50,
      seed: "sideboard-test",
    });
    expect(result).toEqual({
      ok: false,
      error: { kind: "CastCardNotInDeck", name: "Rest in Peace" },
    });
  });
});
