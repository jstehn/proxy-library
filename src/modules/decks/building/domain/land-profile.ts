import type { EntersTapped, LandMechanics } from "@/modules/catalog";
import { isPlayed, type DeckCount } from "@/modules/decks/core/client";
import { cardTypes, COLORS, type ManaColor } from "@/shared/mtg";

// Pure breakdown of a deck's lands for mana-base diagnostics: pure vs. MDFC lands, Turn-1 untapped
// color sources, basic land subtypes, always-tapped lands, and repeatable painlands.

const BASIC_LAND_TYPES = ["Plains", "Island", "Swamp", "Mountain", "Forest"] as const;
type BasicLandType = (typeof BASIC_LAND_TYPES)[number];

export type LandProfileLine = DeckCount &
  Readonly<{
    name: string;
    typeLine: string;
    producedMana?: readonly string[];
    entersTapped?: EntersTapped;
    landMechanics?: LandMechanics;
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

/** Whether a land can enter untapped on Turn 1. */
function canEnterUntappedT1(
  entersTapped: EntersTapped | undefined,
  landMechanics: LandMechanics | undefined,
): boolean {
  if (entersTapped === "always") return false;
  if (entersTapped === "sometimes" && landMechanics?.tappedOnTurnOne) return false;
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

    if (line.landMechanics?.repeatablePain) painLands.add(line.name);

    const untappedT1 = canEnterUntappedT1(enters, line.landMechanics);
    const producedColors = COLORS.filter((color) => (line.producedMana ?? []).includes(color));
    if (untappedT1) {
      for (const color of producedColors) untappedT1Sources[color] += line.quantity;
    }

    playedLands.push({
      line,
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
    const fetchTarget = entry.line.landMechanics?.untappedFetch;
    if (fetchTarget === undefined || fetchTarget === null) continue;
    const fetchedColors = new Set<ManaColor>();
    if (fetchTarget.kind === "types") {
      for (const type of fetchTarget.types) {
        for (const color of colorsByBasicType.get(type) ?? []) fetchedColors.add(color);
      }
    } else {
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
