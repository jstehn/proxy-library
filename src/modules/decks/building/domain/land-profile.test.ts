import { describe, expect, it } from "vitest";
import { isRepeatablePainLand, summarizeLandProfile, type LandProfileLine } from "./land-profile";

const land = (name: string, overrides: Partial<LandProfileLine> = {}): LandProfileLine => ({
  name,
  quantity: 1,
  board: "main",
  typeLine: "Land",
  text: "",
  producedMana: [],
  entersTapped: "never",
  ...overrides,
});

describe("isRepeatablePainLand", () => {
  it("detects painlands, Mana Confluence, City of Brass, Ancient Tomb, and Horizon lands", () => {
    expect(
      isRepeatablePainLand(
        "{T}: Add {C}.\n{T}: Add {R} or {W}. Battlefield Forge deals 1 damage to you.",
      ),
    ).toBe(true);
    expect(isRepeatablePainLand("{T}, Pay 1 life: Add one mana of any color.")).toBe(true);
    expect(
      isRepeatablePainLand(
        "Whenever City of Brass becomes tapped, it deals 1 damage to you.\n{T}: Add one mana of any color.",
      ),
    ).toBe(true);
    expect(isRepeatablePainLand("{T}: Add {C}{C}. Ancient Tomb deals 2 damage to you.")).toBe(true);
    expect(
      isRepeatablePainLand("{T}, Pay 1 life: Add {G} or {W}.\n{1}, {T}, Sacrifice: Draw a card."),
    ).toBe(true);
  });

  it("does not flag shocklands, bolt MDFCs, fetchlands, or normal duals", () => {
    expect(
      isRepeatablePainLand(
        "({T}: Add {R} or {W}.)\nAs Sacred Foundry enters, you may pay 2 life. If you don't, it enters tapped.",
      ),
    ).toBe(false);
    expect(
      isRepeatablePainLand(
        "As Witch-Blessed Meadow enters, you may pay 3 life. If you don't, it enters tapped.\n{T}: Add {W}.",
      ),
    ).toBe(false);
    expect(
      isRepeatablePainLand(
        "{T}, Pay 1 life, Sacrifice Windswept Heath: Search your library for a Forest or Plains card, put it onto the battlefield, then shuffle.",
      ),
    ).toBe(false);
    expect(
      isRepeatablePainLand("{T}: Add one mana of any color in your commander's color identity."),
    ).toBe(false);
  });
});

describe("summarizeLandProfile", () => {
  it("breaks down pure lands, MDFCs, basics, land types, T1 untapped sources, fetchlands, and painlands", () => {
    const lines: LandProfileLine[] = [
      land("Plains", {
        quantity: 3,
        typeLine: "Basic Land — Plains",
        producedMana: ["W"],
        entersTapped: "never",
      }),
      land("Forest", {
        quantity: 2,
        typeLine: "Basic Land — Forest",
        producedMana: ["G"],
        entersTapped: "never",
      }),
      land("Sacred Foundry", {
        typeLine: "Land — Mountain Plains",
        text: "As Sacred Foundry enters, you may pay 2 life. If you don't, it enters tapped.",
        producedMana: ["R", "W"],
        entersTapped: "sometimes",
      }),
      land("Clifftop Retreat", {
        typeLine: "Land",
        text: "Clifftop Retreat enters tapped unless you control a Mountain or a Plains.\n{T}: Add {R} or {W}.",
        producedMana: ["R", "W"],
        entersTapped: "sometimes",
      }),
      land("Spectator Seating", {
        typeLine: "Land",
        text: "Spectator Seating enters tapped unless you have two or more opponents.\n{T}: Add {R} or {W}.",
        producedMana: ["R", "W"],
        entersTapped: "sometimes",
      }),
      land("Jetmir's Garden", {
        typeLine: "Land — Mountain Forest Plains",
        text: "Jetmir's Garden enters tapped.",
        producedMana: ["R", "G", "W"],
        entersTapped: "always",
      }),
      land("Battlefield Forge", {
        typeLine: "Land",
        text: "{T}: Add {C}.\n{T}: Add {R} or {W}. Battlefield Forge deals 1 damage to you.",
        producedMana: ["C", "R", "W"],
        entersTapped: "never",
      }),
      land("Windswept Heath", {
        typeLine: "Land",
        text: "{T}, Pay 1 life, Sacrifice Windswept Heath: Search your library for a Forest or Plains card, put it onto the battlefield, then shuffle.",
        producedMana: [],
        entersTapped: "never",
      }),
      land("Witch Enchanter // Witch-Blessed Meadow", {
        typeLine: "Creature — Human Warlock // Land",
        faceTexts: [
          "When Witch Enchanter enters, destroy target artifact or enchantment an opponent controls.",
          "As Witch-Blessed Meadow enters, you may pay 3 life. If you don't, it enters tapped.\n{T}: Add {W}.",
        ],
        producedMana: ["W"],
        entersTapped: "sometimes",
      }),
      land("Valakut Awakening // Valakut Stoneforge", {
        typeLine: "Instant // Land",
        faceTexts: [
          "Put any number of cards from your hand on the bottom of your library, then draw that many cards plus one.",
          "Valakut Stoneforge enters tapped.\n{T}: Add {R}.",
        ],
        producedMana: ["R"],
        entersTapped: "always",
      }),
      // Maybeboard and non-land spells are ignored.
      land("Mana Confluence", {
        board: "maybe",
        text: "{T}, Pay 1 life: Add one mana of any color.",
        producedMana: ["W", "U", "B", "R", "G"],
      }),
      {
        name: "Sol Ring",
        quantity: 1,
        board: "main",
        typeLine: "Artifact",
        text: "{T}: Add {C}{C}.",
        producedMana: ["C"],
      },
    ];

    const profile = summarizeLandProfile(lines);
    expect(profile).toEqual({
      pureLands: 11,
      mdfcLands: { total: 2, untapped: 1, tapped: 1 },
      basicCount: 5,
      landTypeCounts: {
        Plains: 5, // 3 Plains + Sacred Foundry + Jetmir's Garden
        Island: 0,
        Swamp: 0,
        Mountain: 2, // Sacred Foundry + Jetmir's Garden
        Forest: 3, // 2 Forest + Jetmir's Garden
      },
      alwaysTappedCount: 2, // Jetmir's Garden + Valakut Awakening
      untappedT1Sources: {
        // W: 3 Plains + Sacred Foundry + Spectator Seating + Battlefield Forge + Witch Enchanter + Windswept Heath = 8
        // (Clifftop Retreat excluded: checkland; Jetmir's Garden excluded: always tapped)
        W: 8,
        U: 0,
        B: 0,
        // R: Sacred Foundry + Spectator Seating + Battlefield Forge + Windswept Heath (via Sacred Foundry) = 4
        R: 4,
        // G: 2 Forest + Windswept Heath = 3
        G: 3,
      },
      repeatablePainLands: ["Battlefield Forge"],
    });
  });
});
