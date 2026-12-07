import type { EntersTapped } from "@/modules/catalog";
import { isPlayed, type DeckCount } from "@/modules/decks/core/client";
import { cardTypes, COLORS, type ManaColor } from "@/shared/mtg";

// Pure breakdown of a deck's lands for mana-base diagnostics: pure vs. MDFC lands, Turn-1 untapped
// color sources, basic land subtypes, always-tapped lands, and repeatable painlands.

export const BASIC_LAND_TYPES = ["Plains", "Island", "Swamp", "Mountain", "Forest"] as const;
export type BasicLandType = (typeof BASIC_LAND_TYPES)[number];

export type LandProfileLine = DeckCount &
  Readonly<{
    name: string;
    typeLine: string;
    text: string;
    faceTexts?: readonly string[];
    producedMana?: readonly string[];
    entersTapped?: EntersTapped;
  }>;

export type LandProfile = Readonly<{
  pureLands: number;
  mdfcLands: Readonly<{
    total: number;
    untapped: number;
    tapped: number;
  }>;
  basicCount: number;
  landTypeCounts: Readonly<Record<BasicLandType, number>>;
  alwaysTappedCount: number;
  untappedT1Sources: Readonly<Record<ManaColor, number>>;
  repeatablePainLands: readonly string[];
}>;

/**
 * Conditional tapped lands that cannot enter untapped on Turn 1 because they require other lands
 * already on the battlefield (checklands, tangolands, slowlands). Shocklands, bolt MDFCs,
 * fastlands ("two or fewer other lands"), and bondlands ("two or more opponents") stay T1-untapped.
 */
const T1_TAPPED_CONDITION =
  /enters(?: the battlefield)? tapped unless you control (?:an? (?:plains|island|swamp|mountain|forest)|two or more |three or more )/i;

/**
 * Repeatable painland patterns: a `{T}` mana ability that deals damage or costs life each tap,
 * or City of Brass's triggered damage when tapped. Shocklands / bolt MDFCs pay life once on ETB,
 * not per tap, so they do not match.
 */
const PAIN_TAP_ABILITY =
  /\{T\}[^:\n]*?(?:Pay \d+ life|you lose \d+ life)[^:\n]*?:\s*Add\b|\{T\}[^:\n]*:\s*Add\b[^\n]*?(?:deals \d+ damage to you|you lose \d+ life)/i;
const PAIN_BECOMES_TAPPED = /becomes tapped,\s*it deals \d+ damage to you/i;

/** An activated fetchland ability that puts the fetched land onto the battlefield untapped. */
const UNTAPPED_FETCH =
  /search your library for ([^.\n]*?)\bcard\b[^.\n]*?put it onto the battlefield(?! tapped)/i;

const BASIC_TYPE_PATTERNS: readonly (readonly [BasicLandType, RegExp])[] = [
  ["Plains", /\bplains\b/i],
  ["Island", /\bisland\b/i],
  ["Swamp", /\bswamp\b/i],
  ["Mountain", /\bmountain\b/i],
  ["Forest", /\bforest\b/i],
];

function fullText(line: Pick<LandProfileLine, "text" | "faceTexts">): string {
  if (line.faceTexts !== undefined && line.faceTexts.length > 0) {
    return line.faceTexts.join("\n");
  }
  return line.text;
}

/** Whether a land repeatedly costs life or deals damage to you when tapped for mana. */
export function isRepeatablePainLand(text: string): boolean {
  return PAIN_TAP_ABILITY.test(text) || PAIN_BECOMES_TAPPED.test(text);
}

/** Whether a land can enter untapped on Turn 1. */
function canEnterUntappedT1(entersTapped: EntersTapped | undefined, text: string): boolean {
  if (entersTapped === "always") return false;
  if (entersTapped === "sometimes" && T1_TAPPED_CONDITION.test(text)) return false;
  return true;
}

/** Basic land subtypes present on any Land face of the card's type line. */
function basicTypesOf(typeLine: string): BasicLandType[] {
  const { faces } = cardTypes(typeLine);
  const found = new Set<BasicLandType>();
  for (const face of faces) {
    if (!face.includes("Land")) continue;
    for (const type of BASIC_LAND_TYPES) {
      if (face.includes(type)) found.add(type);
    }
  }
  return [...found];
}

/** Computes a land-mechanics profile for the played (main + commander) boards. */
export function summarizeLandProfile(lines: readonly LandProfileLine[]): LandProfile {
  let pureLands = 0;
  let mdfcUntapped = 0;
  let mdfcTapped = 0;
  let basicCount = 0;
  let alwaysTappedCount = 0;
  const landTypeCounts: Record<BasicLandType, number> = {
    Plains: 0,
    Island: 0,
    Swamp: 0,
    Mountain: 0,
    Forest: 0,
  };
  const untappedT1Sources: Record<ManaColor, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  const painLands = new Set<string>();

  type PlayedLand = {
    line: LandProfileLine;
    text: string;
    isBasic: boolean;
    basicTypes: BasicLandType[];
    untappedT1: boolean;
    producedColors: ManaColor[];
  };

  const playedLands: PlayedLand[] = [];

  for (const line of lines) {
    if (!isPlayed(line.board)) continue;
    const types = cardTypes(line.typeLine);
    if (!types.isLand) continue;

    const text = fullText(line);
    const enters = line.entersTapped ?? "never";
    if (types.isLandOnFront) {
      pureLands += line.quantity;
    } else if (enters === "always") {
      mdfcTapped += line.quantity;
    } else {
      mdfcUntapped += line.quantity;
    }

    if (types.isBasic) basicCount += line.quantity;
    if (enters === "always") alwaysTappedCount += line.quantity;

    const basicTypes = basicTypesOf(line.typeLine);
    for (const type of basicTypes) landTypeCounts[type] += line.quantity;

    if (isRepeatablePainLand(text)) painLands.add(line.name);

    const untappedT1 = canEnterUntappedT1(enters, text);
    const producedColors = COLORS.filter((color) => (line.producedMana ?? []).includes(color));
    if (untappedT1) {
      for (const color of producedColors) untappedT1Sources[color] += line.quantity;
    }

    playedLands.push({
      line,
      text,
      isBasic: types.isBasic,
      basicTypes,
      untappedT1,
      producedColors,
    });
  }

  // Second pass: untapped fetchlands (e.g. Windswept Heath, Prismatic Vista) contribute to
  // untappedT1Sources for every color produced by a T1-untapped fetchable land in the deck.
  const basicColorsInDeck = new Set<ManaColor>();
  const colorsByBasicType = new Map<BasicLandType, Set<ManaColor>>();
  for (const type of BASIC_LAND_TYPES) colorsByBasicType.set(type, new Set());

  for (const entry of playedLands) {
    if (!entry.untappedT1) continue;
    if (entry.isBasic) {
      for (const color of entry.producedColors) basicColorsInDeck.add(color);
    }
    for (const type of entry.basicTypes) {
      const bucket = colorsByBasicType.get(type);
      if (bucket !== undefined) {
        for (const color of entry.producedColors) bucket.add(color);
      }
    }
  }

  for (const entry of playedLands) {
    if (!entry.untappedT1) continue;
    const match = UNTAPPED_FETCH.exec(entry.text);
    if (match === null) continue;
    const sought = match[1] ?? "";
    const fetchedColors = new Set<ManaColor>();
    const namedTypes = BASIC_TYPE_PATTERNS.filter(([, pattern]) => pattern.test(sought)).map(
      ([type]) => type,
    );
    if (namedTypes.length > 0) {
      for (const type of namedTypes) {
        for (const color of colorsByBasicType.get(type) ?? []) fetchedColors.add(color);
      }
    } else if (/\bbasic land\b/i.test(sought)) {
      for (const color of basicColorsInDeck) fetchedColors.add(color);
    }
    // Only add colors not already counted via producedMana (e.g. a fetchland that also taps).
    for (const color of fetchedColors) {
      if (!entry.producedColors.includes(color)) {
        untappedT1Sources[color] += entry.line.quantity;
      }
    }
  }

  return {
    pureLands,
    mdfcLands: {
      total: mdfcUntapped + mdfcTapped,
      untapped: mdfcUntapped,
      tapped: mdfcTapped,
    },
    basicCount,
    landTypeCounts,
    alwaysTappedCount,
    untappedT1Sources,
    repeatablePainLands: [...painLands].sort((a, b) => a.localeCompare(b)),
  };
}
