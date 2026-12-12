// Feel-bad category recognizer for salt & table-disclosure analysis (design doc 80 §4.2, ADR 0027).
import { plainText } from "@/shared/mtg";
import type { CardText, Recognizer } from "../../types";
import { bracketFlags } from "../bracket-flags";

export const FEEL_BAD_CATEGORIES = [
  "mass_land_destruction",
  "mass_artifact_destruction",
  "theft",
  "extra_turns",
  "stax_taxes",
  "slow_turn",
] as const;

export type FeelBadCategory = (typeof FEEL_BAD_CATEGORIES)[number];

const rule = (source: string) => new RegExp(source, "i");

const MASS_ARTIFACT_PATTERNS: readonly RegExp[] = [
  rule(String.raw`\b(destroy|exile) all (?![^.]*\byou control\b)[^.]*\bartifacts\b`),
  rule(String.raw`\bdestroy target artifact you don't control\b[^]*\boverload\b`),
  rule(String.raw`\beach player sacrifices all artifacts\b`),
];

const THEFT_PATTERNS: readonly RegExp[] = [
  rule(
    String.raw`\bgain control of (all|target|up to \w+|each)[^.]*(creature|artifact|permanent|planeswalker|spell)s?`,
  ),
  rule(String.raw`\bexchange control of\b`),
  rule(String.raw`\bcast (it|them|that card|those cards)[^.]*without paying\b[^.]*\bopponent`),
];

const STAX_TAX_PATTERNS: readonly RegExp[] = [
  rule(String.raw`\bspells? (your opponents cast|players cast|cost)[^.]*cost \{\d+\} more\b`),
  rule(String.raw`\bplayers can't cast more than one\b`),
  rule(String.raw`\bopponents can't (cast|draw|search|activate)\b`),
  rule(String.raw`\bwhenever an opponent (casts|draws)[^.]*unless that player pays\b`),
  rule(String.raw`\bcreatures? (your opponents control )?enter(s)? the battlefield tapped\b`),
];

const SLOW_TURN_NAMES = new Set([
  "sensei's divining top",
  "cathars' crusade",
  "scrambleverse",
  "warp world",
  "thieves' auction",
  "shahrazad",
]);

const SLOW_TURN_PATTERNS: readonly RegExp[] = [
  rule(String.raw`\{\d+\}:\s*look at the top (three|3) cards of your library, then put them back`),
  rule(String.raw`\bshuffle your library\b[^.]*\brepeat this process\b`),
];

/** Classify a card's feel-bad categories from its printed name and oracle text. Pure. */
export function classifyFeelBadCategories(card: CardText): readonly FeelBadCategory[] {
  const categories = new Set<FeelBadCategory>();
  const flags = bracketFlags.recognize(card);
  if (flags.includes("landDenial")) categories.add("mass_land_destruction");
  if (flags.includes("extraTurn")) categories.add("extra_turns");

  const texts = card.faces.map((face) => plainText(face.text));
  const names = card.faces.map((face) => face.name.trim().toLowerCase());

  if (texts.some((text) => MASS_ARTIFACT_PATTERNS.some((pattern) => pattern.test(text)))) {
    categories.add("mass_artifact_destruction");
  }
  if (texts.some((text) => THEFT_PATTERNS.some((pattern) => pattern.test(text)))) {
    categories.add("theft");
  }
  if (texts.some((text) => STAX_TAX_PATTERNS.some((pattern) => pattern.test(text)))) {
    categories.add("stax_taxes");
  }
  if (
    names.some((name) => SLOW_TURN_NAMES.has(name)) ||
    texts.some((text) => SLOW_TURN_PATTERNS.some((pattern) => pattern.test(text)))
  ) {
    categories.add("slow_turn");
  }

  return FEEL_BAD_CATEGORIES.filter((category) => categories.has(category));
}

export const feelBadCategories: Recognizer<"feelBadCategories"> = {
  id: "feel-bad-categories",
  field: "feelBadCategories",
  recognize: classifyFeelBadCategories,
};
