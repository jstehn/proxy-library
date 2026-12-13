import { describe, expect, it } from "vitest";
import { aLine, aRules } from "../testing/deck-view";
import {
  contestedCopies,
  contestedLineSummary,
  formatContestedBadge,
  formatContestedTooltip,
} from "./contested";
import { problemsOfLines } from "./deck-view";
import { effectiveOwned, maybeboardNeeds } from "./rules";

describe("contestedCopies (design doc 81)", () => {
  it("returns cards where 2+ active decks exceed owned virtual + real copies", () => {
    const contested = contestedCopies([
      {
        oracleId: "sol-ring",
        ownedGame: 1,
        ownedReal: 1,
        decks: [
          { deckId: 1, deckName: "Elves", quantity: 1 },
          { deckId: 2, deckName: "Goblins", quantity: 1 },
          { deckId: 3, deckName: "Artifacts", quantity: 1 },
        ],
      },
      {
        oracleId: "arcane-signet",
        ownedGame: 2,
        ownedReal: 1,
        decks: [
          { deckId: 1, deckName: "Elves", quantity: 1 },
          { deckId: 2, deckName: "Goblins", quantity: 1 },
        ],
      },
      {
        oracleId: "single-deck-short",
        ownedGame: 0,
        ownedReal: 0,
        decks: [{ deckId: 1, deckName: "Elves", quantity: 4 }],
      },
    ]);

    expect(contested).toEqual([
      {
        oracleId: "sol-ring",
        totalDemand: 3,
        owned: 2,
        ownedGame: 1,
        ownedReal: 1,
        shortfall: 1,
        deckCount: 3,
        decks: [
          { deckId: 3, deckName: "Artifacts", quantity: 1 },
          { deckId: 1, deckName: "Elves", quantity: 1 },
          { deckId: 2, deckName: "Goblins", quantity: 1 },
        ],
      },
    ]);
  });

  it("excludes real copies when usesRealCards is false and sorts by shortfall descending", () => {
    const contested = contestedCopies([
      {
        oracleId: "rhystic-study",
        ownedGame: 0,
        ownedReal: 2,
        usesRealCards: false,
        decks: [
          { deckId: 1, deckName: "Azorius", quantity: 1 },
          { deckId: 2, deckName: "Dimir", quantity: 1 },
        ],
      },
      {
        oracleId: "lightning-bolt",
        ownedGame: 4,
        ownedReal: 0,
        decks: [
          { deckId: 1, deckName: "Burn", quantity: 4 },
          { deckId: 2, deckName: "Prowess", quantity: 4 },
        ],
      },
    ]);

    expect(contested.map((item) => [item.oracleId, item.shortfall])).toEqual([
      ["lightning-bolt", 4],
      ["rhystic-study", 2],
    ]);
  });
});

describe("contestedLineSummary and formatting", () => {
  it("flags contested counted lines and formats badge and tooltip", () => {
    const line = aLine("Sol Ring", {
      quantity: 1,
      owned: 1,
      otherDecks: [
        { deckId: 2, name: "Artifacts", quantity: 1, available: 1 },
        { deckId: 3, name: "Dragons", quantity: 1, available: 1 },
      ],
    });
    const summary = contestedLineSummary(line);
    if (summary === null) throw new Error("expected contested summary");
    expect(summary.deckCount).toBe(3);
    expect(summary.totalDemand).toBe(3);
    expect(formatContestedBadge(summary)).toBe("Used in 3 decks (own 1)");
    expect(formatContestedTooltip(summary)).toBe(
      "Used in 3 decks (own 1) · Also in: Artifacts (1), Dragons (1)",
    );
  });

  it("ignores basic lands, maybeboard lines, and uncontested lines", () => {
    const otherDecks = [{ deckId: 2, name: "Other", quantity: 1, available: 1 }];
    expect(
      contestedLineSummary(aLine("Forest", { isBasicLand: true, owned: 0, otherDecks })),
    ).toBeNull();
    expect(
      contestedLineSummary(aLine("Sol Ring", { board: "maybe", owned: 1, otherDecks })),
    ).toBeNull();
    expect(contestedLineSummary(aLine("Sol Ring", { owned: 2, otherDecks }))).toBeNull();
  });
});

describe("strict ownership mode (design doc 81)", () => {
  it("effectiveOwned subtracts copies used elsewhere only in strict mode", () => {
    expect(effectiveOwned(2, 2, false)).toBe(2);
    expect(effectiveOwned(2, 2, true)).toBe(0);
    expect(effectiveOwned(3, 1, true)).toBe(2);
    expect(effectiveOwned(1, 5, true)).toBe(0);
  });

  it("problemsOfLines marks contested copies Short when strictOwnership is true", () => {
    const line = aLine("Sol Ring", {
      quantity: 1,
      owned: 1,
      free: 0,
      otherDecks: [{ deckId: 2, name: "Other", quantity: 1, available: 1 }],
    });
    const rules = { [line.oracleId]: aRules("Sol Ring") };

    expect(problemsOfLines("casual", [line], rules, { strictOwnership: false })).toEqual([]);
    expect(problemsOfLines("casual", [line], rules, { strictOwnership: true })).toEqual([
      { kind: "Short", oracleId: line.oracleId, name: "Sol Ring", needed: 1, owned: 0 },
    ]);
  });
});

describe("maybeboardNeeds (design doc 81)", () => {
  it("returns unowned or short non-basic maybeboard cards as game copies wanted", () => {
    const needs = maybeboardNeeds([
      aLine("Rhystic Study", { board: "maybe", quantity: 1, owned: 0, ownedReal: 0, free: 0 }),
      aLine("Lightning Bolt", { board: "maybe", quantity: 4, owned: 2, ownedReal: 1, free: 2 }),
      aLine("Sol Ring", { board: "maybe", quantity: 1, owned: 1, ownedReal: 0, free: 1 }),
      aLine("Forest", {
        board: "maybe",
        quantity: 5,
        owned: 0,
        ownedReal: 0,
        free: 0,
        isBasicLand: true,
      }),
      aLine("Main Deck Card", { board: "main", quantity: 1, owned: 0, ownedReal: 0, free: 0 }),
    ]);

    expect(needs).toEqual([
      { oracleId: "oracle-Rhystic Study", quantity: 1 },
      { oracleId: "oracle-Lightning Bolt", quantity: 3 },
    ]);
  });

  it("uses free copies in strict ownership mode", () => {
    const needs = maybeboardNeeds(
      [aLine("Mana Drain", { board: "maybe", quantity: 1, owned: 1, ownedReal: 0, free: 0 })],
      { strictOwnership: true },
    );
    expect(needs).toEqual([{ oracleId: "oracle-Mana Drain", quantity: 2 }]);
  });
});
