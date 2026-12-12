// Artifact & MV-scaling profile recognizer (design doc 80 §4.2, #4, #12, ADR 0027).
import { hasTypeWord, isLand, plainText } from "@/shared/mtg";
import type { CardText, Recognizer } from "../../types";

export type RevealUntilKind = "artifact" | "creature" | "nonland" | null;

export type ArtifactProfile = Readonly<{
  isSacFodder: boolean;
  isTokenMaker: boolean;
  hasLtbValue: boolean;
  scalesWithCount: boolean;
  scalesWithManaValue: boolean;
  revealUntilKind: RevealUntilKind;
}>;

const ARTIFACT_TOKEN_PATTERN =
  /\bcreate [^.]*(?:treasure|clue|food|blood|map|powerstone|myr|thopter|servo|golem|construct|artifact)[^.]*tokens?\b/i;
const LTB_VALUE_PATTERN =
  /\bwhen(?:ever)? [^.]*(?:dies|is put into a graveyard from the battlefield|leaves the battlefield)\b/i;
const COUNT_SCALING_PATTERN =
  /\bwhenever an artifact (?:enters|is put into a graveyard|leaves)[^.]*(?:deals? 1 damage|each opponent loses 1 life|put a \+1\/\+1 counter)\b|\bfor each artifact you control\b/i;
const MV_SCALING_PATTERN =
  /\b(?:equal to (?:that|the sacrificed) artifact's mana value|where x is that artifact's mana value|greatest mana value among artifacts)\b/i;
const REVEAL_ARTIFACT_PATTERN =
  /\breveal cards from the top of your library until you reveal an artifact\b/i;
const REVEAL_CREATURE_PATTERN =
  /\breveal cards from the top of your library until you reveal a creature\b/i;
const REVEAL_NONLAND_PATTERN =
  /\breveal cards from the top of your library until you reveal a nonland\b|\bcascade\b|\bdiscover \d+\b/i;

function hasSelfSacrifice(lowerText: string, faceNames: readonly string[]): boolean {
  if (
    lowerText.includes("sacrifice this artifact") ||
    lowerText.includes("sacrifice this creature") ||
    lowerText.includes("sacrifice ~")
  ) {
    return true;
  }
  for (const name of faceNames) {
    const lowerName = name.trim().toLowerCase();
    if (lowerName !== "" && lowerText.includes(`sacrifice ${lowerName}`)) {
      return true;
    }
  }
  return false;
}

/** Classify artifact fodder/token/LTB/scaling/reveal-until properties from oracle text. */
export function classifyArtifactProfile(card: CardText): ArtifactProfile {
  const combined = card.faces.map((face) => plainText(face.text)).join("\n");
  const lowerCombined = combined.toLowerCase();
  const typeLine = card.faces.map((face) => face.typeLine).join(" // ");
  const isArtifact = hasTypeWord(typeLine, ["Artifact"]);
  const cardIsLand = isLand(typeLine);

  const isTokenMaker = ARTIFACT_TOKEN_PATTERN.test(combined);
  const hasLtbValue = LTB_VALUE_PATTERN.test(combined);
  const selfSac = hasSelfSacrifice(
    lowerCombined,
    card.faces.map((face) => face.name),
  );
  const cheapEtbCantrip =
    card.manaValue <= 2 &&
    lowerCombined.includes("enters") &&
    lowerCombined.includes("draw a card");
  const isSacFodder =
    isArtifact &&
    !cardIsLand &&
    ((card.manaValue <= 2 && (hasLtbValue || selfSac || cheapEtbCantrip)) ||
      (card.manaValue <= 3 && selfSac));

  const scalesWithManaValue = MV_SCALING_PATTERN.test(combined);
  const scalesWithCount = !scalesWithManaValue && COUNT_SCALING_PATTERN.test(combined);

  let revealUntilKind: RevealUntilKind = null;
  if (REVEAL_ARTIFACT_PATTERN.test(combined)) {
    revealUntilKind = "artifact";
  } else if (REVEAL_CREATURE_PATTERN.test(combined)) {
    revealUntilKind = "creature";
  } else if (REVEAL_NONLAND_PATTERN.test(combined)) {
    revealUntilKind = "nonland";
  }

  return {
    isSacFodder,
    isTokenMaker,
    hasLtbValue,
    scalesWithCount,
    scalesWithManaValue,
    revealUntilKind,
  };
}

export const artifactProfile: Recognizer<"artifactProfile"> = {
  id: "artifact-profile",
  field: "artifactProfile",
  recognize: classifyArtifactProfile,
};
