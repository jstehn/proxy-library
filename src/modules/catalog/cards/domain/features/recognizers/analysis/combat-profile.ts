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

export const PROTECTION_KINDS = ["hexproof", "indestructible", "shroud", "recast_rescue"] as const;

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
const PROTECTION_FROM_PATTERN = /\bprotection from\b/i;
const CANT_BLOCK_PATTERN = /\bcreatures? (?:can't|cannot) block\b|\btarget creature can't block\b/i;

const GRANTS_HASTE_PATTERN =
  /\b(?:equipped|enchanted|target|creatures? you control|it|they)[^.]*\b(?:has|have|gain|gains)\b[^.]*\bhaste\b/i;
const HEXPROOF_PATTERN = /\bhexproof\b/i;
const INDESTRUCTIBLE_PATTERN = /\bindestructible\b/i;
const SHROUD_PATTERN = /\bshroud\b/i;
const RECAST_RESCUE_PATTERN =
  /\bput your commander into your hand from the command zone\b|\breturn (?:target|equipped) creature to its owner's hand\b/i;

/** Classify a card's combat evasion, haste-granting, protection, and equipment traits. */
export function classifyCombatProfile(card: CardText): CombatProfile {
  const combined = card.faces.map((face) => plainText(face.text)).join("\n");
  const typeLine = card.faces.map((face) => face.typeLine).join(" // ");
  const keywordSet = new Set(card.keywords.map((keyword) => keyword.toLowerCase()));
  const isEquipment = /\bEquipment\b/i.test(typeLine);
  const isGrantingCard =
    isEquipment ||
    /\b(?:Aura|Instant|Sorcery|Enchantment|Artifact|Land)\b/i.test(typeLine) ||
    /\b(?:creatures? you control|target creature|another target creature)\b/i.test(combined);

  const evasion = new Set<EvasionKind>();
  if (UNBLOCKABLE_PATTERN.test(combined)) evasion.add("unblockable");
  if (isGrantingCard && (TRAMPLE_PATTERN.test(combined) || keywordSet.has("trample"))) {
    if (
      isEquipment ||
      /\b(?:equipped|enchanted|target|creatures? you control)\b[^.]*\btrample\b/i.test(combined)
    ) {
      evasion.add("trample");
    }
  }
  if (
    isGrantingCard &&
    /\b(?:equipped|enchanted|target|creatures? you control)\b[^.]*\bflying\b/i.test(combined)
  ) {
    evasion.add("flying");
  }
  if (PROTECTION_FROM_PATTERN.test(combined)) evasion.add("protection");
  if (CANT_BLOCK_PATTERN.test(combined)) evasion.add("cant_block");

  const grantsHaste = GRANTS_HASTE_PATTERN.test(combined);

  const protection = new Set<ProtectionKind>();
  const grantsProtectionToOther =
    isEquipment ||
    /\b(?:equipped|enchanted|target|creatures? you control|permanents? you control)\b/i.test(
      combined,
    );
  if (grantsProtectionToOther && HEXPROOF_PATTERN.test(combined)) protection.add("hexproof");
  if (grantsProtectionToOther && INDESTRUCTIBLE_PATTERN.test(combined)) {
    protection.add("indestructible");
  }
  const grantsShroud = grantsProtectionToOther && SHROUD_PATTERN.test(combined);
  if (grantsShroud) protection.add("shroud");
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
