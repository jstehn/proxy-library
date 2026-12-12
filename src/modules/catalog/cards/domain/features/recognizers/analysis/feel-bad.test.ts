import { describe, expect, it } from "vitest";
import type { CardText } from "../../types";
import { classifyFeelBadCategories } from "./feel-bad";

function card(name: string, text: string, typeLine = "Artifact"): CardText {
  return {
    oracleId: `oracle-${name.toLowerCase()}`,
    faces: [{ name, typeLine, text }],
    producedMana: [],
    keywords: [],
    manaValue: 3,
  };
}

describe("feelBadCategories recognizer", () => {
  it("flags mass land destruction, mass artifact destruction, theft, extra turns, stax, and slow turns", () => {
    expect(classifyFeelBadCategories(card("Blood Moon", "Nonbasic lands are Mountains."))).toEqual([
      "mass_land_destruction",
    ]);
    expect(
      classifyFeelBadCategories(
        card("Vandalblast", "Destroy target artifact you don't control. Overload {4}{R}"),
      ),
    ).toEqual(["mass_artifact_destruction"]);
    expect(
      classifyFeelBadCategories(
        card(
          "Hellkite Tyrant",
          "Flying, trample. Whenever Hellkite Tyrant deals combat damage to a player, gain control of all artifacts that player controls.",
        ),
      ),
    ).toEqual(["theft"]);
    expect(
      classifyFeelBadCategories(
        card("Time Warp", "Target player takes an extra turn after this one."),
      ),
    ).toEqual(["extra_turns"]);
    expect(
      classifyFeelBadCategories(
        card(
          "Rhystic Study",
          "Whenever an opponent casts a spell, you may draw a card unless that player pays {1}.",
        ),
      ),
    ).toEqual(["stax_taxes"]);
    expect(
      classifyFeelBadCategories(
        card(
          "Sensei's Divining Top",
          "{1}: Look at the top three cards of your library, then put them back in any order.",
        ),
      ),
    ).toEqual(["slow_turn"]);
    expect(classifyFeelBadCategories(card("Sol Ring", "{T}: Add {C}{C}."))).toEqual([]);
  });
});
