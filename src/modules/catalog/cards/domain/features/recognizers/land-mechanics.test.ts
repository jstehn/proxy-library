import { describe, expect, it } from "vitest";
import type { CardText } from "../types";
import { landMechanics } from "./land-mechanics";

function cardWithText(text: string, typeLine = "Land"): CardText {
  return {
    oracleId: "test-id",
    faces: [{ name: "Test Land", typeLine, text }],
    producedMana: [],
    keywords: [],
    manaValue: 0,
  };
}

describe("landMechanics recognizer", () => {
  it("detects repeatable painlands, Mana Confluence, City of Brass, Ancient Tomb, and Horizon lands", () => {
    expect(
      landMechanics.recognize(
        cardWithText(
          "{T}: Add {C}.\n{T}: Add {R} or {W}. Battlefield Forge deals 1 damage to you.",
        ),
      ).repeatablePain,
    ).toBe(true);
    expect(
      landMechanics.recognize(cardWithText("{T}, Pay 1 life: Add one mana of any color."))
        .repeatablePain,
    ).toBe(true);
    expect(
      landMechanics.recognize(
        cardWithText(
          "Whenever City of Brass becomes tapped, it deals 1 damage to you.\n{T}: Add one mana of any color.",
        ),
      ).repeatablePain,
    ).toBe(true);
    expect(
      landMechanics.recognize(cardWithText("{T}: Add {C}{C}. Ancient Tomb deals 2 damage to you."))
        .repeatablePain,
    ).toBe(true);
    expect(
      landMechanics.recognize(
        cardWithText("{T}, Pay 1 life: Add {G} or {W}.\n{1}, {T}, Sacrifice: Draw a card."),
      ).repeatablePain,
    ).toBe(true);
  });

  it("does not flag shocklands, bolt MDFCs, fetchlands, or normal duals as painlands", () => {
    expect(
      landMechanics.recognize(
        cardWithText(
          "({T}: Add {R} or {W}.)\nAs Sacred Foundry enters, you may pay 2 life. If you don't, it enters tapped.",
        ),
      ).repeatablePain,
    ).toBe(false);
    expect(
      landMechanics.recognize(
        cardWithText(
          "As Witch-Blessed Meadow enters, you may pay 3 life. If you don't, it enters tapped.\n{T}: Add {W}.",
        ),
      ).repeatablePain,
    ).toBe(false);
    expect(
      landMechanics.recognize(
        cardWithText(
          "{T}, Pay 1 life, Sacrifice Windswept Heath: Search your library for a Forest or Plains card, put it onto the battlefield, then shuffle.",
        ),
      ).repeatablePain,
    ).toBe(false);
    expect(
      landMechanics.recognize(
        cardWithText("{T}: Add one mana of any color in your commander's color identity."),
      ).repeatablePain,
    ).toBe(false);
  });

  it("detects T1-tapped conditional lands and untapped fetchlands", () => {
    expect(
      landMechanics.recognize(
        cardWithText(
          "Clifftop Retreat enters tapped unless you control a Mountain or a Plains.\n{T}: Add {R} or {W}.",
        ),
      ).tappedOnTurnOne,
    ).toBe(true);
    expect(
      landMechanics.recognize(
        cardWithText(
          "Spectator Seating enters tapped unless you have two or more opponents.\n{T}: Add {R} or {W}.",
        ),
      ).tappedOnTurnOne,
    ).toBe(false);
    expect(
      landMechanics.recognize(
        cardWithText(
          "{T}, Pay 1 life, Sacrifice Windswept Heath: Search your library for a Forest or Plains card, put it onto the battlefield, then shuffle.",
        ),
      ).untappedFetch,
    ).toEqual({ kind: "types", types: ["Plains", "Forest"] });
    expect(
      landMechanics.recognize(
        cardWithText(
          "{T}, Pay 1 life, Sacrifice Prismatic Vista: Search your library for a basic land card, put it onto the battlefield, then shuffle.",
        ),
      ).untappedFetch,
    ).toEqual({ kind: "basic" });
  });
});
