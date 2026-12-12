// Card-advantage classification recognizer (design doc 80 §4.2, #5, ADR 0027).
import { plainText } from "@/shared/mtg";
import type { CardText, Recognizer } from "../../types";

export const CARD_ADVANTAGE_CATEGORIES = [
  "true_draw",
  "filtering",
  "recursion",
  "theft",
  "may_draw",
] as const;

export type CardAdvantageCategory = (typeof CARD_ADVANTAGE_CATEGORIES)[number];

export type CardAdvantageProfile = Readonly<{
  category: CardAdvantageCategory | null;
  isRepeatable: boolean;
  /** Weight toward the true card-advantage target: 1 for true_draw, 0.5 for may_draw, 0 otherwise. */
  weight: 0 | 0.5 | 1;
}>;

const rule = (source: string) => new RegExp(source, "i");

const FILTERING_PATTERNS: readonly RegExp[] = [
  rule(String.raw`\bdraw (?:a|one|two|three|up to \w+|\d+) cards?, then discard\b`),
  rule(String.raw`\bdiscard (?:a|one|two|three|up to \w+|\d+) cards?(?:,)? then draw\b`),
  rule(String.raw`\byou may discard a card\. if you do, draw a card\b`),
  rule(String.raw`\bdiscard a card: draw a card\b`),
];

const RECURSION_PATTERNS: readonly RegExp[] = [
  rule(
    String.raw`\breturn target [^.]*card from your graveyard to (?:your hand|the battlefield)\b`,
  ),
  rule(String.raw`\bput target [^.]*card from (?:a|your) graveyard onto the battlefield\b`),
  rule(String.raw`\bcreate a token that's a copy of target creature card in your graveyard\b`),
];

const THEFT_PATTERNS: readonly RegExp[] = [
  rule(
    String.raw`\bgain control of (?:all|target|up to \w+|each)[^.]*(?:creature|artifact|permanent|planeswalker|spell)s?`,
  ),
  rule(String.raw`\bexile the top [^.]*each opponent's library[^.]*you may (?:play|cast)\b`),
  rule(String.raw`\bcast (?:it|them|that card|those cards)[^.]*without paying\b[^.]*\bopponent`),
];

const MAY_DRAW_PATTERN = rule(String.raw`\byou may draw (?:a|one|\d+) cards?\b`);
const DRAW_ANY_PATTERN = rule(String.raw`\bdraw (?:a|two|three|four|five|x|\d+) cards?\b`);
const DRAW_MULTIPLE_PATTERN = rule(
  String.raw`\bdraw (?:two|three|four|five|x|[2-9]|\d{2,}) cards?\b`,
);
const REPEATABLE_TRIGGER_PATTERN = rule(
  String.raw`(?:\{T\}|at the beginning of|whenever |^\s*[+-]\d+:|\{\d+\},\s*\{T\})`,
);
const SACRIFICE_SELF_PATTERN = rule(String.raw`\bsacrifice ~`);
const CANTRIP_ONLY_TYPES = /\b(?:Instant|Sorcery)\b/i;

/** Classify a card's card-advantage role (true draw, filtering, recursion, theft, may-draw). */
export function classifyCardAdvantage(card: CardText): CardAdvantageProfile {
  const texts = card.faces.map((face) => plainText(face.text));
  const combined = texts.join("\n");
  const typeLine = card.faces.map((face) => face.typeLine).join(" // ");

  const hasFiltering = FILTERING_PATTERNS.some((pattern) => pattern.test(combined));
  const hasRecursion = RECURSION_PATTERNS.some((pattern) => pattern.test(combined));
  const hasTheft = THEFT_PATTERNS.some((pattern) => pattern.test(combined));
  const hasMayDraw = MAY_DRAW_PATTERN.test(combined);
  const hasDraw = DRAW_ANY_PATTERN.test(combined);

  // Pure loot/rummage (unless it also has recursion like Daretti, Scrap Savant, where recursion is distinct).
  if (hasFiltering && !hasRecursion) {
    return {
      category: "filtering",
      isRepeatable:
        REPEATABLE_TRIGGER_PATTERN.test(combined) && !SACRIFICE_SELF_PATTERN.test(combined),
      weight: 0,
    };
  }

  if (hasDraw) {
    const isSelfSacrifice = SACRIFICE_SELF_PATTERN.test(combined);
    const isRepeatable =
      !CANTRIP_ONLY_TYPES.test(typeLine) &&
      !isSelfSacrifice &&
      REPEATABLE_TRIGGER_PATTERN.test(combined);

    // "When ~ enters or is put into a graveyard, draw a card" (Ichor Wellspring) -> 2 cards total = true burst
    const isDoubleTriggerDraw = /enters the battlefield or (?:dies|is put into a graveyard)/i.test(
      combined,
    );
    const drawsMultiple = DRAW_MULTIPLE_PATTERN.test(combined);

    if (hasMayDraw && !drawsMultiple) {
      return { category: "may_draw", isRepeatable, weight: 0.5 };
    }

    if (isRepeatable || drawsMultiple || isDoubleTriggerDraw) {
      return { category: "true_draw", isRepeatable, weight: 1 };
    }

    // Single-card cantrip ("draw a card" on an instant/sorcery or self-sacrificing rock like Mind Stone)
    return { category: "filtering", isRepeatable: false, weight: 0 };
  }

  if (hasRecursion) {
    return {
      category: "recursion",
      isRepeatable:
        REPEATABLE_TRIGGER_PATTERN.test(combined) && !SACRIFICE_SELF_PATTERN.test(combined),
      weight: 0,
    };
  }

  if (hasTheft) {
    return {
      category: "theft",
      isRepeatable: REPEATABLE_TRIGGER_PATTERN.test(combined),
      weight: 0,
    };
  }

  return { category: null, isRepeatable: false, weight: 0 };
}

export const cardAdvantage: Recognizer<"cardAdvantage"> = {
  id: "card-advantage",
  field: "cardAdvantage",
  recognize: classifyCardAdvantage,
};
