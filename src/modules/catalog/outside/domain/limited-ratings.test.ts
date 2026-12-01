import { describe, expect, it } from "vitest";
import { cardTotals, gameDataColumns, newTally, tallyGame } from "./limited-ratings";

const HEADER = [
  "expansion",
  "won",
  "deck_Shock",
  "opening_hand_Shock",
  "drawn_Shock",
  "opening_hand_Llanowar Elves",
  "drawn_Llanowar Elves",
  "opening_hand_Unpaired",
];

describe("gameDataColumns", () => {
  it("pairs each card's opening-hand and drawn columns", () => {
    const columns = gameDataColumns(HEADER);
    expect(columns).toEqual({
      won: 1,
      cards: [
        { name: "Shock", openingHand: 3, drawn: 4 },
        { name: "Llanowar Elves", openingHand: 5, drawn: 6 },
      ],
    });
  });

  it("explains what's missing instead of guessing", () => {
    expect(gameDataColumns(["expansion", "drawn_Shock"])).toBe("no `won` column");
    expect(gameDataColumns(["won", "deck_Shock"])).toMatch(/no `opening_hand_`/);
  });
});

describe("tallyGame", () => {
  it("counts a card in hand when it was in the opening hand or drawn, and its wins", () => {
    const columns = gameDataColumns(HEADER);
    if (typeof columns === "string") throw new Error(columns);
    const tally = newTally(columns);
    tallyGame(tally, ["FDN", "True", "1", "1", "0", "0", "0", "0"]); // Shock in hand, won
    tallyGame(tally, ["FDN", "False", "1", "0", "1", "0", "1", "0"]); // both drawn, lost
    tallyGame(tally, ["FDN", "True", "1", "0", "0", "0", "0", "0"]); // in deck, never seen
    expect(cardTotals(tally)).toEqual([
      { name: "Shock", gamesInHand: 2, winsInHand: 1 },
      { name: "Llanowar Elves", gamesInHand: 1, winsInHand: 0 },
    ]);
  });

  it("leaves out cards that were never in hand", () => {
    const columns = gameDataColumns(HEADER);
    if (typeof columns === "string") throw new Error(columns);
    const tally = newTally(columns);
    tallyGame(tally, ["FDN", "True", "1", "1", "0", "0", "0", "0"]);
    expect(cardTotals(tally).map((card) => card.name)).toEqual(["Shock"]);
  });
});
