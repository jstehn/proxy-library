// Voltron & combat readiness recognizer (design doc 80 §4.2, #6, ADR 0027).
import { plainText } from "@/shared/mtg";
import type { CardText, Recognizer } from "../../types";

export const EVASION_KINDS = [
  "unblockable",
  "trample",
  "flying",
  "protection",
  "cant_block",
] as const;

export type EvasionKind = (typeof EVASION_KINDS)[number];

export const PROTECTION_KINDS = [
  "hexproof",
  "indestructible",
  "shroud",
  "protection_from",
  "recast_rescue",
] as const;

export type ProtectionKind = (typeof PROTECTION_KINDS)[number];

export type CombatProfile = Readonly<{
  evasion: readonly EvasionKind[];
  grantsHaste: boolean;
  protection: readonly ProtectionKind[];
  grantsShroud: boolean;
  isEquipment: boolean;
}>;

const UNBLOCKABLE_PATTERN = /\bcan't be blocked\b/i;
const TRAMPLE_PATTERN = /\btrample\b/i;
const CANT_BLOCK_PATTERN = /\bcreatures? (?:can't|cannot) block\b|\btarget creature can't block\b/i;

const FRIENDLY_GRANT_SUBJECT =
  "(?:equipped creature|enchanted creature|target (?:creature|permanent)|another target creature|creatures? you control|permanents? you control|commanders? you control)";
const FRIENDLY_GRANT_CLAUSE_REGEX = new RegExp(
  `\\b${FRIENDLY_GRANT_SUBJECT}[^.]*\\b(?:has|have|gain|gains)\\b`,
  "i",
);
const GRANTS_KEYWORD_REGEX = new RegExp(
  `\\b${FRIENDLY_GRANT_SUBJECT}[^.]*\\b(?:has|have|gain|gains)\\b[^.]*\\b(haste|hexproof|indestructible|shroud|protection from|trample|flying)\\b`,
  "gi",
);
const RECAST_RESCUE_PATTERN =
  /\bput your commander into your hand from the command zone\b|\breturn (?:target|equipped) creature to its owner's hand\b|\bchoose new targets for target spell\b|\bphases? out\b|\bif it had counters on it,\s*put those counters on\b/i;

/** Classify a card's combat evasion, haste-granting, protection, and equipment traits. */
export function classifyCombatProfile(card: CardText): CombatProfile {
  const combined = card.faces.map((face) => plainText(face.text)).join("\n");
  const typeLine = card.faces.map((face) => face.typeLine).join(" // ");
  const isEquipment = /\bEquipment\b/i.test(typeLine);

  const granted = new Set<string>();
  for (const sentence of combined.split(/[.!\n]+/)) {
    if (/\blose[s]?\b/i.test(sentence)) continue;
    GRANTS_KEYWORD_REGEX.lastIndex = 0;
    let match = GRANTS_KEYWORD_REGEX.exec(sentence);
    while (match !== null) {
      granted.add(match[1].toLowerCase());
      match = GRANTS_KEYWORD_REGEX.exec(sentence);
    }
    // Also catch multi-keyword clauses like "has shroud and haste" or "has trample and lifelink".
    if (FRIENDLY_GRANT_CLAUSE_REGEX.test(sentence)) {
      const lower = sentence.toLowerCase();
      for (const kw of [
        "haste",
        "hexproof",
        "indestructible",
        "shroud",
        "protection from",
        "trample",
        "flying",
      ]) {
        if (lower.includes(kw)) granted.add(kw);
      }
    }
  }

  const evasion = new Set<EvasionKind>();
  if (UNBLOCKABLE_PATTERN.test(combined)) evasion.add("unblockable");
  if (granted.has("trample") || (isEquipment && TRAMPLE_PATTERN.test(combined))) {
    evasion.add("trample");
  }
  if (granted.has("flying")) evasion.add("flying");
  if (granted.has("protection from")) evasion.add("protection");
  if (CANT_BLOCK_PATTERN.test(combined)) evasion.add("cant_block");

  const grantsHaste = granted.has("haste");

  const protection = new Set<ProtectionKind>();
  if (granted.has("hexproof")) protection.add("hexproof");
  if (granted.has("indestructible")) protection.add("indestructible");
  const grantsShroud = granted.has("shroud");
  if (grantsShroud) protection.add("shroud");
  if (granted.has("protection from")) protection.add("protection_from");
  if (RECAST_RESCUE_PATTERN.test(combined)) protection.add("recast_rescue");

  return {
    evasion: EVASION_KINDS.filter((kind) => evasion.has(kind)),
    grantsHaste,
    protection: PROTECTION_KINDS.filter((kind) => protection.has(kind)),
    grantsShroud,
    isEquipment,
  };
}

export const combatProfile: Recognizer<"combatProfile"> = {
  id: "combat-profile",
  field: "combatProfile",
  recognize: classifyCombatProfile,
};
