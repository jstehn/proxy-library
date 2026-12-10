import { describe, expect, it } from "vitest";
import { summarizeLandProfile, type LandProfileLine } from "./land-profile";

const land = (name: string, overrides: Partial<LandProfileLine> = {}): LandProfileLine => ({
  name,
  quantity: 1,
  board: "main",
  typeLine: "Land",
  producedMana: [],
  entersTapped: "never",
  ...overrides,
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
        producedMana: ["R", "W"],
        entersTapped: "sometimes",
      }),
      land("Clifftop Retreat", {
        typeLine: "Land",
        producedMana: ["R", "W"],
        entersTapped: "sometimes",
        landMechanics: { repeatablePain: false, tappedOnTurnOne: true, untappedFetch: null },
      }),
      land("Spectator Seating", {
        typeLine: "Land",
        producedMana: ["R", "W"],
        entersTapped: "sometimes",
        landMechanics: { repeatablePain: false, tappedOnTurnOne: false, untappedFetch: null },
      }),
      land("Jetmir's Garden", {
        typeLine: "Land — Mountain Forest Plains",
        producedMana: ["R", "G", "W"],
        entersTapped: "always",
      }),
      land("Battlefield Forge", {
        typeLine: "Land",
        producedMana: ["C", "R", "W"],
        entersTapped: "never",
        landMechanics: { repeatablePain: true, tappedOnTurnOne: false, untappedFetch: null },
      }),
      land("Windswept Heath", {
        typeLine: "Land",
        producedMana: [],
        entersTapped: "never",
        landMechanics: {
          repeatablePain: false,
          tappedOnTurnOne: false,
          untappedFetch: { kind: "types", types: ["Plains", "Forest"] },
        },
      }),
      land("Witch Enchanter // Witch-Blessed Meadow", {
        typeLine: "Creature — Human Warlock // Land",
        producedMana: ["W"],
        entersTapped: "sometimes",
      }),
      land("Valakut Awakening // Valakut Stoneforge", {
        typeLine: "Instant // Land",
        producedMana: ["R"],
        entersTapped: "always",
      }),
      // Maybeboard and non-land spells are ignored.
      land("Mana Confluence", {
        board: "maybe",
        producedMana: ["W", "U", "B", "R", "G"],
        landMechanics: { repeatablePain: true, tappedOnTurnOne: false, untappedFetch: null },
      }),
      {
        name: "Sol Ring",
        quantity: 1,
        board: "main",
        typeLine: "Artifact",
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
