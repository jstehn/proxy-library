// Commander Spellbook two-card combo domain types and bracket classifier (design doc 52, ADR 0025).

export type SpellbookTwoCardCombo = Readonly<{
  id: string;
  oracleIdA: string;
  oracleIdB: string;
  cardNameA: string;
  cardNameB: string;
  produces: readonly string[];
  bracketTag: string | null;
  manaValue: number | null;
  forcesBracket: 3 | 4;
}>;

/**
 * Maps Commander Spellbook's `bracketTag` and total mana cost to the lowest Commander bracket
 * that allows the two-card combo.
 *
 * Per Wizards' December 14, 2026 Commander Bracket update, Brackets 1–3 (Exhibition,
 * Battlecruiser, and Clash) disallow all two-card combos regardless of mana cost or turn;
 * Bracket 4+ (High-Power / Unlimited) allows them.
 */
export function twoCardComboBracket(bracketTag: string | null, manaValue: number | null): 3 | 4 {
  void bracketTag;
  void manaValue;
  return 4;
}

/** Canonicalizes a pair of oracle IDs and card names so `oracleIdA <= oracleIdB`. */
export function canonicalComboPair(
  a: Readonly<{ oracleId: string; name: string }>,
  b: Readonly<{ oracleId: string; name: string }>,
): Readonly<{
  oracleIdA: string;
  oracleIdB: string;
  cardNameA: string;
  cardNameB: string;
}> {
  if (a.oracleId <= b.oracleId) {
    return { oracleIdA: a.oracleId, oracleIdB: b.oracleId, cardNameA: a.name, cardNameB: b.name };
  }
  return { oracleIdA: b.oracleId, oracleIdB: a.oracleId, cardNameA: b.name, cardNameB: a.name };
}
