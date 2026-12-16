import { describe, expect, it } from "vitest";
import { canonicalComboPair, twoCardComboBracket } from "./spellbook";

describe("twoCardComboBracket", () => {
  it("forces bracket 4 for all two-card combos regardless of Spellbook tag or mana value (Dec 2026 rules)", () => {
    expect(twoCardComboBracket("R", 10)).toBe(4);
    expect(twoCardComboBracket("r", null)).toBe(4);
    expect(twoCardComboBracket("S", 3)).toBe(4);
    expect(twoCardComboBracket("P", 5)).toBe(4);
    expect(twoCardComboBracket("C", 4)).toBe(4);
    expect(twoCardComboBracket(null, 3)).toBe(4);
    expect(twoCardComboBracket(null, 6)).toBe(4);
    expect(twoCardComboBracket(null, 7)).toBe(4);
    expect(twoCardComboBracket(null, null)).toBe(4);
  });
});

describe("canonicalComboPair", () => {
  it("orders the pair deterministically by oracleId", () => {
    expect(
      canonicalComboPair(
        { oracleId: "zzz", name: "Thassa's Oracle" },
        { oracleId: "aaa", name: "Demonic Consultation" },
      ),
    ).toEqual({
      oracleIdA: "aaa",
      oracleIdB: "zzz",
      cardNameA: "Demonic Consultation",
      cardNameB: "Thassa's Oracle",
    });
  });
});
