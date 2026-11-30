import { cardTypes, plainText } from "@/shared/mtg";
import type { CardText, Recognizer, TapMana } from "../types";

// What one tap of a card makes (design doc 76, step 5). It reads each face's own rules text,
// without reminder text: a card that makes Treasure or Powerstone tokens has "{T}: Add" only in
// the token's reminder, and isn't a mana source itself. A land still counts through Scryfall's
// produced mana, since a basic-typed dual's tap ability is all reminder text.

const FIVE_LANDS = /activate only if you control five or more lands/i;
const SEVEN_LANDS = /seven or more lands/i;
/**
 * A line that makes mana again and again: an activated ability ("{T}: Add {G}", "+1: Add {R}{R}",
 * "Sacrifice a creature: Add {C}{C}") or a trigger at the start of a step. A spell's "Add {B}{B}{B}"
 * and an enters trigger make mana once, so they don't count.
 */
const REPEATABLE_MANA = [/^[^:"]+:[^"]*\badds?\b/i, /^at the beginning of\b[^"]*\badds?\b/i];
/** "Add three mana of any one color": the count in words. */
const TAP_ADDS_WORDS = /\{T\}[^.]*Add\s+(one|two|three|four|five)\s+mana/i;
const NUMBER_WORDS: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
};
const TAP_ADDS_SYMBOLS = /\{T\}[^.]*Add\s+((?:\{[WUBRGC]\})+)/i;
const MANA_SYMBOLS = new Set(["W", "U", "B", "R", "G", "C"]);

/** How much mana one tap adds, with no board to look at (Urza's lands and doublers need one). */
function manaPerTap(card: CardText, texts: readonly string[], isLand: boolean): number {
  if (texts.some((text) => FIVE_LANDS.test(text))) return 0;
  if (texts.some((text) => SEVEN_LANDS.test(text))) return 1;
  for (const text of texts) {
    const symbols = TAP_ADDS_SYMBOLS.exec(text)?.[1];
    if (symbols !== undefined) return symbols.match(/\{/g)?.length ?? 0;
    const word = TAP_ADDS_WORDS.exec(text)?.[1]?.toLowerCase();
    if (word !== undefined) return NUMBER_WORDS[word] ?? 1;
  }
  const first = card.producedMana[0]?.toUpperCase();
  if (first !== undefined && MANA_SYMBOLS.has(first)) return 1;
  return isLand ? 1 : 0;
}

export const tapMana: Recognizer<"tapMana"> = {
  id: "tap-mana",
  field: "tapMana",
  recognize(card): TapMana {
    const texts = card.faces.map((face) => plainText(face.text));
    const typeLine = card.faces.map((face) => face.typeLine).join(" // ");
    const isLand = cardTypes(typeLine).isLand;
    const tapsForMana = texts.some((text) =>
      text.split("\n").some((line) => REPEATABLE_MANA.some((pattern) => pattern.test(line.trim()))),
    );
    const isSource = tapsForMana || (isLand && card.producedMana.length > 0);
    return {
      isSource,
      amount: isSource ? manaPerTap(card, texts, isLand) : 0,
      requiresFiveLands: texts.some((text) => FIVE_LANDS.test(text)),
    };
  },
};
