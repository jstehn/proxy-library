import type { BracketFlag, ManaSymbol, SignalIO, SignalKind, Tag, Theme } from "@/shared/mtg";
import type { CardFace } from "../types";
import type { ArtifactProfile } from "./recognizers/analysis/artifact-profile";
import type { CardAdvantageProfile } from "./recognizers/analysis/card-advantage";
import type { CombatProfile } from "./recognizers/analysis/combat-profile";
import type { FeelBadCategory } from "./recognizers/analysis/feel-bad";
import type { RulesAnnotationKind } from "./recognizers/analysis/rules-annotations";

/** What the recognizers read: one oracle card's printed faces and Scryfall's `produced_mana`. */
export type CardText = Readonly<{
  oracleId: string;
  faces: ReadonlyArray<Pick<CardFace, "name" | "typeLine" | "text">>;
  producedMana: readonly string[];
  /** Scryfall's keyword list ("Flying", "Ward"). */
  keywords: readonly string[];
  manaValue: number;
}>;

/** One thing a card's text shows, with a card search that finds more like it. */
export type SignalFact = Readonly<{ kind: SignalKind; name: string; followUp: string }>;

/** Whether and how much mana a card adds when tapped (moved unchanged from decks/domain/mana.ts). */
export type TapMana = Readonly<{
  /** A `{T}` ability that adds mana, or Scryfall lists mana the card produces. */
  isSource: boolean;
  /** Mana added by one tap; 0 when it depends on the board (a Temple needs five lands). */
  amount: number;
  /** "Activate only if you control five or more lands". */
  requiresFiveLands: boolean;
}>;

/** Whether a land enters the battlefield tapped: always, only sometimes ("unless …"), or never. */
export type EntersTapped = "never" | "sometimes" | "always";

/** A spell that puts a land onto the battlefield (Rampant Growth): how it enters, what it fetches. */
export type LandFetch = Readonly<{
  entersTapped: boolean;
  /** The colours of the basic land types it may fetch ("G" for a Forest); all five for "a basic". */
  colors: readonly ManaSymbol[];
}>;

export type BasicLandSubtype = "Plains" | "Island" | "Swamp" | "Mountain" | "Forest";

export type UntappedFetchTarget =
  Readonly<{ kind: "types"; types: readonly BasicLandSubtype[] }> | Readonly<{ kind: "basic" }>;

/** Land-specific rules parsed from oracle text for mana-base diagnostics. */
export type LandMechanics = Readonly<{
  /** Repeatedly costs life or deals damage when tapped for mana (painlands, City of Brass). */
  repeatablePain: boolean;
  /** Conditional tapped land that cannot enter untapped on Turn 1 (checklands, tangolands, slowlands). */
  tappedOnTurnOne: boolean;
  /** Activated fetchland ability putting a land onto the battlefield untapped, or null. */
  untappedFetch: UntappedFetchTarget | null;
}>;

/** Every feature a recognizer fills, by field name. Each field has exactly one recognizer. */
export type CardFeatureFields = Readonly<{
  tapMana: TapMana;
  entersTapped: EntersTapped;
  /** Set for a spell that fetches a land onto the battlefield; null for every other card. */
  landFetch: LandFetch | null;
  /** Land-specific mana-base mechanics (painlands, T1-tapped conditions, untapped fetches). */
  landMechanics: LandMechanics;
  /** The card gives an opponent something (cards, life, mana, a creature): a drawback on a land. */
  helpsOpponents: boolean;
  /** The `is:` land cycles the card belongs to ("shockland", …); empty when it is not a land. */
  landCycles: readonly string[];
  /** What job the card does in a deck (ramp, draw, removal, …), in `TAGS` order. */
  roleTags: readonly Tag[];
  /** What deck the card plays into (counters, tokens, …), in `THEMES` order. */
  themes: readonly Theme[];
  /** What deck a commander with this text leads, in `THEMES` order. */
  leaderThemes: readonly Theme[];
  /** Land denial and extra turns, from the text (Game Changers are Scryfall's own list). */
  bracketFlags: readonly Exclude<BracketFlag, "gameChanger">[];
  /** What the card's text mentions, for the deck-level counting in decks (design doc 28). */
  signals: readonly SignalFact[];
  /** Keyword abilities the card gives to other cards ("creatures you control have haste"). */
  grants: readonly string[];
  /** The themes the card makes and uses: a Treasure maker makes treasures, a payoff uses them. */
  signalIO: SignalIO;
  /** Each face's rules text without reminder text and with the card's own names as "~". */
  faces: readonly Readonly<{ plainText: string }>[];
  /** Feel-bad categories for salt & table-disclosure analysis (design doc 80). */
  feelBadCategories: readonly FeelBadCategory[];
  /** Card-advantage bucket & repeatability (design doc 80 #5). */
  cardAdvantage: CardAdvantageProfile;
  /** Combat evasion, haste-granting, protection & shroud profile (design doc 80 #6). */
  combatProfile: CombatProfile;
  /** Common rules-interaction edge-case flags (design doc 80 #8). */
  rulesAnnotations: readonly RulesAnnotationKind[];
  /** Artifact fodder, token-making, LTB value, scaling & reveal-until profile (design doc 80 #4). */
  artifactProfile: ArtifactProfile;
}>;

export type CardFeatures = Readonly<{ featuresVersion: number }> & CardFeatureFields;

/** One recognizer fills the one field it owns, from one card's text. Pure. */
export type Recognizer<Field extends keyof CardFeatureFields> = Readonly<{
  id: string;
  field: Field;
  recognize(card: CardText): CardFeatureFields[Field];
}>;

export type AnyRecognizer = {
  [Field in keyof CardFeatureFields]: Recognizer<Field>;
}[keyof CardFeatureFields];
