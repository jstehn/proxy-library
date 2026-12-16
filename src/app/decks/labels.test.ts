import { describe, expect, it } from "vitest";
import {
  cardFitChangeText,
  cutReasonText,
  deckScoreChangeText,
  findingText,
  findingWithCards,
  ratingInWords,
  reasonText,
  swapReasonText,
  uncheckedText,
} from "./labels";
import type { DeckScore } from "@/modules/decks";

// Cut reasons in words (design doc 32): what the builder's panel and rank_cuts say. They're hints
// from simple checks, so they describe what was found rather than tell the player what to do.

describe("cutReasonText", () => {
  it("says why a card is weak or worth keeping", () => {
    expect(cutReasonText({ kind: "noFit" })).toBe("Matches none of the themes the app found");
    expect(cutReasonText({ kind: "fits", reasons: [{ kind: "theme", theme: "tokens" }] })).toMatch(
      /^Fits: /,
    );
    expect(cutReasonText({ kind: "surplusRole", tag: "ramp", count: 14, target: 10 })).toBe(
      "Ramp: 14 in the deck, target 10",
    );
    expect(cutReasonText({ kind: "neededRole", tag: "wipe", count: 2, target: 3 })).toBe(
      "Board wipes: 2 in the deck, target 3 (short)",
    );
    expect(cutReasonText({ kind: "topHeavy", manaValue: 7, average: 3.6 })).toBe(
      "7 mana, and the curve averages 3.6",
    );
    expect(cutReasonText({ kind: "overBracket", target: 2, flags: ["gameChanger"] })).toBe(
      "a Game Changer: over your bracket 2 target",
    );
    expect(cutReasonText({ kind: "notOwned", short: 1 })).toBe("You're short 1");
    expect(cutReasonText({ kind: "edhrec", inclusionPct: 45, synergyPct: 18 })).toBe(
      "EDHREC: 45% of decks (+18% synergy)",
    );
  });
});

describe("bracket labels", () => {
  it("formats two-card combo, fast mana, game changer, land denial, and extra turn findings", () => {
    expect(
      findingText({
        rule: "twoCardCombos",
        cards: ["Thassa's Oracle", "Demonic Consultation"],
        count: 1,
        forces: 4,
      }),
    ).toBe("Two-card combo (bracket 4)");
    expect(
      findingWithCards({
        rule: "twoCardCombos",
        cards: ["Kiki-Jiki", "Zealous Conscripts"],
        count: 1,
        forces: 4,
      }),
    ).toBe("Two-card combo (bracket 4): Kiki-Jiki + Zealous Conscripts");
    expect(
      findingText({
        rule: "fastMana",
        cards: ["Ancient Tomb"],
        count: 1,
        forces: 4,
      }),
    ).toBe("1 permanent fast mana card (banned in bracket 3; up to 3 in bracket 4)");
    expect(
      findingText({
        rule: "fastMana",
        cards: ["Ancient Tomb", "Chrome Mox", "Mana Vault", "Mox Diamond"],
        count: 4,
        forces: 5,
      }),
    ).toBe("4 permanent fast mana cards (more than 3: bracket 5)");
    expect(
      findingText({
        rule: "gameChangers",
        cards: ["A", "B", "C", "D"],
        count: 4,
        forces: 4,
      }),
    ).toBe("4 Game Changers (4–6: bracket 4)");
    expect(
      findingText({
        rule: "gameChangers",
        cards: ["A", "B", "C", "D", "E", "F", "G"],
        count: 7,
        forces: 5,
      }),
    ).toBe("7 Game Changers (more than 6: bracket 5)");
    expect(
      findingText({
        rule: "landDenial",
        cards: ["Armageddon"],
        count: 1,
        forces: 5,
      }),
    ).toBe("1 mass land denial card (bracket 5)");
    expect(
      findingText({
        rule: "extraTurns",
        cards: ["Time Warp"],
        count: 1,
        forces: 1,
      }),
    ).toBe("1 extra-turn card (at most 1 in brackets 1–3)");
    expect(
      findingText({
        rule: "extraTurns",
        cards: ["Time Warp", "Nexus of Fate"],
        count: 2,
        forces: 4,
      }),
    ).toBe("2 extra-turn cards (multiple extra turns: bracket 4)");
    expect(uncheckedText(["intent"])).toBe("Not checked: how you play the deck.");
    expect(uncheckedText(["intent", "combos"])).toBe(
      "Not checked: two-card combos, and how you play the deck.",
    );
    expect(reasonText({ kind: "combo", partners: ["Kiki-Jiki, Mirror Breaker"] })).toBe(
      "Combos with Kiki-Jiki, Mirror Breaker",
    );
  });
});

// Design doc 76: the builder says why in words and never shows a rating or score number.
describe("ratings and scores in words", () => {
  it("lists what speaks for a card, strongest first, then what speaks against it", () => {
    const words = ratingInWords({
      rating: 62,
      logit: 0.5,
      parts: [
        { kind: "themeFit", contribution: 0.6, label: "fits Tokens" },
        { kind: "combo", contribution: 1, label: "combos with Ashnod's Altar" },
        {
          kind: "curvePenalty",
          contribution: -0.4,
          label: "the deck already has plenty at 6 mana",
        },
      ],
    });
    expect(words).toBe(
      "For it: combos with Ashnod's Altar; fits Tokens. Against it: the deck already has plenty at 6 mana.",
    );
    expect(words).not.toMatch(/\d{2}/);
  });

  it("names what a set of swaps improves, without the score", () => {
    const score = (overrides: Partial<DeckScore>): DeckScore => ({
      total: 50,
      cardQuality: 0.5,
      roleCoverage: 0.5,
      curveScore: 0.5,
      colorBalance: 0.5,
      synergyCohesion: 0.5,
      bracketPenalty: 0,
      budgetPenalty: 0,
      metrics: {
        averageManaValue: 3,
        rampCount: 10,
        drawCount: 10,
        removalCount: 8,
        wipeCount: 3,
        cardQualityMean: 0.5,
        gameChangerCount: 0,
        addedPriceCents: 0,
      },
      ...overrides,
    });
    expect(deckScoreChangeText(score({}), score({ curveScore: 0.6, colorBalance: 0.7 }))).toBe(
      "These swaps improve the mana curve and color balance.",
    );
    expect(deckScoreChangeText(score({}), score({ total: 51 }))).toBe(
      "These swaps keep the deck about as it is.",
    );
    expect(cardFitChangeText(7)).toBe("The new card fits the deck better");
    expect(cardFitChangeText(-3)).toMatch(/helps the deck as a whole/);
  });
});

describe("similarity in words", () => {
  it("says how alike cards are as a band, never a percentage", () => {
    expect(reasonText({ kind: "embedSim", closeness: "close" })).toBe("Reads much like your deck");
    expect(cutReasonText({ kind: "embedSim", closeness: "some" })).toBe(
      "Reads a bit like your deck",
    );
    expect(swapReasonText({ kind: "similarEffect", closeness: "close", sameManaValue: true })).toBe(
      "Does nearly the same thing for the same mana",
    );
    expect(swapReasonText({ kind: "similarEffect", closeness: "some", sameManaValue: false })).toBe(
      "Does a similar thing",
    );
  });
});
