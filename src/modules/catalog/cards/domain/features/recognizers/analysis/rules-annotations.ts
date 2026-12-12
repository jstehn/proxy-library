// Rules-interaction annotation recognizer (design doc 80 §4.2, #8, ADR 0027).
import { plainText } from "@/shared/mtg";
import type { CardText, Recognizer } from "../../types";

export const RULES_ANNOTATION_KINDS = [
  "spell_only_cost_reducer",
  "token_copy_maker",
  "strictly_less_mv_target",
  "same_player_swap",
  "exile_after_recursion",
  "shroud_blocks_equip",
] as const;

export type RulesAnnotationKind = (typeof RULES_ANNOTATION_KINDS)[number];

const SPELL_ONLY_REDUCER_PATTERN =
  /\b(?:spells?|red spells?|artifact spells?|creature spells?|instant and sorcery spells?) you cast cost \{\d+\} less to cast\b/i;
const TOKEN_COPY_PATTERN = /\bcreate a token that's a copy of\b/i;
const STRICTLY_LESS_MV_PATTERN = /\bmana value less than\b/i;
const SAME_PLAYER_SWAP_PATTERN =
  /\btarget artifact a player controls and target artifact card in that player's graveyard\b/i;
const EXILE_AFTER_RECURSION_PATTERN =
  /\b(?:unearth|encore)\b|\bif it would leave the battlefield, exile it instead\b/i;
const SHROUD_EQUIPMENT_PATTERN = /\bshroud\b/i;

/** Detect common rules-interaction edge cases in a card's oracle text and keywords. */
export function classifyRulesAnnotations(card: CardText): readonly RulesAnnotationKind[] {
  const combined = card.faces.map((face) => plainText(face.text)).join("\n");
  const typeLine = card.faces.map((face) => face.typeLine).join(" // ");
  const keywordsLower = card.keywords.map((keyword) => keyword.toLowerCase());

  const found = new Set<RulesAnnotationKind>();
  if (SPELL_ONLY_REDUCER_PATTERN.test(combined)) found.add("spell_only_cost_reducer");
  if (TOKEN_COPY_PATTERN.test(combined)) found.add("token_copy_maker");
  if (STRICTLY_LESS_MV_PATTERN.test(combined)) found.add("strictly_less_mv_target");
  if (SAME_PLAYER_SWAP_PATTERN.test(combined)) found.add("same_player_swap");
  if (
    keywordsLower.includes("unearth") ||
    keywordsLower.includes("encore") ||
    EXILE_AFTER_RECURSION_PATTERN.test(combined)
  ) {
    found.add("exile_after_recursion");
  }
  if (/\bEquipment\b/i.test(typeLine) && SHROUD_EQUIPMENT_PATTERN.test(combined)) {
    found.add("shroud_blocks_equip");
  }

  return RULES_ANNOTATION_KINDS.filter((kind) => found.has(kind));
}

export const rulesAnnotations: Recognizer<"rulesAnnotations"> = {
  id: "rules-annotations",
  field: "rulesAnnotations",
  recognize: classifyRulesAnnotations,
};
