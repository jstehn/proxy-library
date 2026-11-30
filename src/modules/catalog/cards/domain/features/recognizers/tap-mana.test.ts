import { describe, expect, it } from "vitest";
import { fixtureCard } from "../../../../../../../tests/fixtures/features/cards";
import { tapMana } from "./tap-mana";

// The pattern for every recognizer: a table over real card text, plus near misses.

describe("tap-mana reads", () => {
  it.each([
    { card: "Sol Ring", expected: { isSource: true, amount: 2, requiresFiveLands: false } },
    { card: "Llanowar Elves", expected: { isSource: true, amount: 1, requiresFiveLands: false } },
    { card: "Mana Vault", expected: { isSource: true, amount: 3, requiresFiveLands: false } },
    { card: "Azorius Chancery", expected: { isSource: true, amount: 2, requiresFiveLands: false } },
    { card: "Forest", expected: { isSource: true, amount: 1, requiresFiveLands: false } },
    { card: "Wastes", expected: { isSource: true, amount: 1, requiresFiveLands: false } },
    // "Add one mana of any color": no symbols to count, so Scryfall's produced mana decides.
    {
      card: "Birds of Paradise",
      expected: { isSource: true, amount: 1, requiresFiveLands: false },
    },
    // Depends on the board, so no amount without one.
    {
      card: "Temple of the False God",
      expected: { isSource: true, amount: 0, requiresFiveLands: true },
    },
    {
      card: "Shrine of the Forsaken Gods",
      expected: { isSource: true, amount: 1, requiresFiveLands: false },
    },
    // A basic-typed dual's tap ability is all reminder text: produced mana keeps it a source.
    { card: "Badlands", expected: { isSource: true, amount: 1, requiresFiveLands: false } },
    // The count in words.
    { card: "Gilded Lotus", expected: { isSource: true, amount: 3, requiresFiveLands: false } },
    // Repeatable mana that isn't "{T}: Add" in one sentence: a loyalty ability, a tap ability
    // whose "add" comes in its second sentence.
    {
      card: "Chandra, Flameshaper",
      expected: { isSource: true, amount: 1, requiresFiveLands: false },
    },
    {
      card: "Selvala, Explorer Returned",
      expected: { isSource: true, amount: 1, requiresFiveLands: false },
    },
    // A land on the back face still makes mana.
    {
      card: "Bala Ged Recovery // Bala Ged Sanctuary",
      expected: { isSource: true, amount: 1, requiresFiveLands: false },
    },
  ])("$card", ({ card, expected }) => {
    expect(tapMana.recognize(fixtureCard(card))).toEqual(expected);
  });
});

describe("tap-mana ignores", () => {
  it.each([
    "Wrath of God",
    "Cultivate",
    "Delver of Secrets // Insectile Aberration",
    // Token makers: the "{T}: Add" is the token's reminder text, not the card's (design doc 76).
    "Cityscape Leveler",
    "Pirate's Pillage",
    "Smothering Tithe",
    // A ritual or an enters trigger makes mana once: not something to tap.
    "Dark Ritual",
    "Burning-Tree Emissary",
  ])("%s", (card) => {
    expect(tapMana.recognize(fixtureCard(card))).toEqual({
      isSource: false,
      amount: 0,
      requiresFiveLands: false,
    });
  });
});
