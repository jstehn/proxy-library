import type {
  Bracket,
  CardRating,
  Closeness,
  CommanderPlan,
  BracketEstimate,
  BracketFinding,
  BracketWarning,
  DeckProblem,
  CutReason,
  DeckScore,
  DraftReason,
  Format,
  LandReason,
  LandTargetReason,
  Reason,
  SwapReason,
} from "@/modules/decks";
import { BRACKET_NAMES, plural } from "@/modules/decks/client";
import { assertNever } from "@/shared/kernel";
import { type BracketFlag, curveSlotLabel, type Tag, THEME_LABELS } from "@/shared/mtg";

export const FORMAT_LABELS: Record<Format, string> = {
  casual: "Casual (no rules)",
  standard: "Standard",
  pioneer: "Pioneer",
  modern: "Modern",
  legacy: "Legacy",
  vintage: "Vintage",
  pauper: "Pauper",
  historic: "Historic",
  commander: "Commander",
  brawl: "Brawl",
  oathbreaker: "Oathbreaker",
  limited: "Limited (40 cards)",
};

/** A format's label from text that might not be a format (an old feed event, say). */
export function formatLabel(format: string): string {
  const labels: Readonly<Record<string, string | undefined>> = FORMAT_LABELS;
  return labels[format] ?? format;
}

/** A deck problem in plain words. */
export function problemText(problem: DeckProblem): string {
  switch (problem.kind) {
    case "Short":
      return `You own ${problem.owned} ${problem.name}, and the deck uses ${problem.needed}.`;
    case "TooFewCards":
      return `The main deck has ${problem.count} cards; it needs at least ${problem.minimum}.`;
    case "WrongSize":
      return `The deck has ${problem.count} cards; it needs exactly ${problem.required}.`;
    case "SideboardTooBig":
      return `The sideboard has ${problem.count} cards; the most is ${problem.maximum}.`;
    case "TooManyCopies":
      return `${problem.count} copies of ${problem.name}; the most allowed is ${problem.maximum}.`;
    case "NotLegal":
      return `${problem.name} is ${problem.status.replace("_", " ")} in this format.`;
    case "CommanderMissing":
      return "Choose a commander (put a card on the commander board).";
    case "OathbreakerMissing":
      return "Choose an Oathbreaker (put a Planeswalker on the commander board).";
    case "SignatureSpellMissing":
      return "Choose a Signature Spell (put an Instant or Sorcery on the commander board).";
    case "TooManyCommanders":
      return `${problem.count} commanders; the most is 2.`;
    case "CommanderInvalid":
      return `${problem.name} can't be a commander (a commander is a legendary creature, a legendary Vehicle or Spacecraft with power and toughness, or says it can be your commander).`;
    case "OutsideColorIdentity":
      return `${problem.name} is outside your commander's colors.`;
    case "CommandersCantPair":
      return `${problem.names[0]} and ${problem.names[1]} can't share the command zone: two commanders need Partner, Partner with each other, Friends forever, a Background with Choose a Background, or a Doctor with Doctor's companion.`;
    default:
      return assertNever(problem);
  }
}

/** "Bracket 3 · Clash" (design doc 31). */
function bracketLabel(bracket: Bracket): string {
  return `Bracket ${bracket} · ${BRACKET_NAMES[bracket]}`;
}

/** The estimate's headline: "Bracket 1–2", "Bracket 3 · Clash", "Bracket 4–5", "Bracket 5 · Unlimited". */
export function estimateLabel(estimate: BracketEstimate): string {
  const { low, high } = estimate.range;
  return low === high ? bracketLabel(low) : `Bracket ${low}–${high}`;
}

const copies = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** One reason for the bracket, in words, without the card names (the panel lists those). */
export function findingText(finding: BracketFinding): string {
  switch (finding.rule) {
    case "gameChangers":
      if (finding.forces === 3) {
        return `${copies(finding.count, "Game Changer", "Game Changers")} (up to 3 in bracket 3)`;
      }
      if (finding.forces === 4) {
        return `${finding.count} Game Changers (4–6: bracket 4)`;
      }
      return `${finding.count} Game Changers (more than 6: bracket 5)`;
    case "fastMana":
      return finding.forces === 4
        ? `${copies(finding.count, "permanent fast mana card", "permanent fast mana cards")} (banned in bracket 3; up to 3 in bracket 4)`
        : `${finding.count} permanent fast mana cards (more than 3: bracket 5)`;
    case "landDenial":
      return `${copies(finding.count, "mass land denial card", "mass land denial cards")} (bracket 5)`;
    case "extraTurns":
      return finding.forces === 1
        ? `${copies(finding.count, "extra-turn card", "extra-turn cards")} (at most 1 in brackets 1–3)`
        : `${finding.count} extra-turn cards (multiple extra turns: bracket 4)`;
    case "twoCardCombos":
      return `Two-card combo (bracket ${finding.forces})`;
    default:
      return assertNever(finding.rule);
  }
}

/** A finding with its cards: "2 Game Changers (up to 3 in bracket 3): Rhystic Study, …". */
export function findingWithCards(finding: BracketFinding): string {
  return finding.rule === "twoCardCombos"
    ? `${findingText(finding)}: ${finding.cards.join(" + ")}`
    : `${findingText(finding)}: ${finding.cards.join(", ")}`;
}

/** The over-target warning in words. */
export function bracketWarningText(warning: BracketWarning): string {
  return `The cards make this at least bracket ${warning.floor}, over your target of ${warning.target}: ${warning.findings.map(findingWithCards).join("; ")}.`;
}

/** What the estimate can't check, in words. */
const UNCHECKED_TEXT = "Not checked: two-card combos, and how you play the deck.";

export function uncheckedText(unchecked: readonly ("intent" | "combos")[]): string {
  return unchecked.includes("combos") ? UNCHECKED_TEXT : "Not checked: how you play the deck.";
}

/** Role tags as the builder names them (design doc 19). */
export const TAG_LABELS: Record<Tag, string> = {
  ramp: "Ramp",
  draw: "Card draw",
  removal: "Removal",
  wipe: "Board wipes",
  counter: "Counterspells",
  tutor: "Tutors",
  protection: "Protection",
};

/** A card's text similarity to the deck, in words (design doc 76). */
function readsLikeDeck(closeness: Closeness): string {
  return closeness === "close" ? "Reads much like your deck" : "Reads a bit like your deck";
}

function edhrecReasonText(inclusionPct: number, synergyPct: number): string {
  const sign = synergyPct >= 0 ? "+" : "";
  return `EDHREC: ${inclusionPct}% of decks (${sign}${synergyPct}% synergy)`;
}

/** Why a card is suggested, in words (design doc 20). */
export function reasonText(reason: Reason): string {
  switch (reason.kind) {
    case "theme":
      return THEME_LABELS[reason.theme];
    case "tribe":
      return plural(reason.tribe);
    case "role":
      return reason.count === undefined || reason.target === undefined
        ? TAG_LABELS[reason.tag]
        : `${TAG_LABELS[reason.tag]} (${reason.count} of ${reason.target})`;
    case "keyword":
      return reason.keyword;
    case "edhrec":
      return edhrecReasonText(reason.inclusionPct, reason.synergyPct);
    case "synergy":
      return reason.label;
    case "combo":
      return `Combos with ${reason.partners.slice(0, 2).join(", ")}`;
    case "embedSim":
      return readsLikeDeck(reason.closeness);
    default:
      return assertNever(reason);
  }
}

/**
 * A card's rating in words, no numbers (design doc 76): what speaks for it, strongest first, then
 * what speaks against it. For a tooltip; the visible line is the reasons.
 */
export function ratingInWords(rating: CardRating): string {
  const forIt = rating.parts
    .filter((part) => part.contribution > 0)
    .sort((a, b) => b.contribution - a.contribution)
    .map((part) => part.label);
  const againstIt = rating.parts
    .filter((part) => part.contribution < 0)
    .sort((a, b) => a.contribution - b.contribution)
    .map((part) => part.label);
  const sentences: string[] = [];
  if (forIt.length > 0) sentences.push(`For it: ${forIt.join("; ")}.`);
  if (againstIt.length > 0) sentences.push(`Against it: ${againstIt.join("; ")}.`);
  return sentences.join(" ");
}

/** The parts of a deck score in words, for "what the optimizer's swaps improve". */
const DECK_SCORE_WORDS = {
  cardQuality: "card quality",
  roleCoverage: "ramp, draw and removal counts",
  curveScore: "the mana curve",
  colorBalance: "color balance",
  synergyCohesion: "how well the cards work together",
} as const satisfies Partial<Record<keyof DeckScore, string>>;

/** A part counts as improved past this, so rounding noise isn't reported. */
const DECK_SCORE_EPSILON = 0.005;

/** What a set of swaps improves, in words: "Improves the mana curve and color balance." */
export function deckScoreChangeText(before: DeckScore, after: DeckScore): string {
  const improved = (Object.keys(DECK_SCORE_WORDS) as (keyof typeof DECK_SCORE_WORDS)[])
    .filter((part) => after[part] - before[part] > DECK_SCORE_EPSILON)
    .map((part) => DECK_SCORE_WORDS[part]);
  if (improved.length === 0) return "These swaps keep the deck about as it is.";
  const list =
    improved.length === 1
      ? improved[0]
      : `${improved.slice(0, -1).join(", ")} and ${improved[improved.length - 1]}`;
  return `These swaps improve ${list}.`;
}

/** One optimizer swap's effect on the cards themselves, in words. */
export function cardFitChangeText(netCardRatingGain: number): string {
  if (netCardRatingGain > 0) return "The new card fits the deck better";
  if (netCardRatingGain === 0) return "The two cards fit about the same";
  return "The new card fits a little less on its own, but helps the deck as a whole";
}

/** Bracket flags in words, for a cut's reason. */
const FLAG_WORDS: Readonly<Record<BracketFlag, string>> = {
  gameChanger: "a Game Changer",
  fastMana: "permanent fast mana",
  landDenial: "mass land denial",
  extraTurn: "an extra turn",
};

/** Why a card scores low (or high) on the cut checks, in words (design doc 32). Hints, not verdicts. */
export function cutReasonText(reason: CutReason): string {
  switch (reason.kind) {
    case "noFit":
      return "Matches none of the themes the app found";
    case "fits":
      return `Fits: ${reason.reasons.map(reasonText).join(", ")}`;
    case "surplusRole":
      return `${TAG_LABELS[reason.tag]}: ${reason.count} in the deck, target ${reason.target}`;
    case "neededRole":
      return `${TAG_LABELS[reason.tag]}: ${reason.count} in the deck, target ${reason.target} (short)`;
    case "topHeavy":
      return `${reason.manaValue} mana, and the curve averages ${reason.average}`;
    case "overBracket":
      return `${reason.flags.map((flag) => FLAG_WORDS[flag]).join(", ")}: over your bracket ${reason.target} target`;
    case "notOwned":
      return `You're short ${reason.short}`;
    case "edhrec":
      return edhrecReasonText(reason.inclusionPct, reason.synergyPct);
    case "embedSim":
      return readsLikeDeck(reason.closeness);
    default:
      return assertNever(reason);
  }
}

/** Why a one-step swap is suggested, in words (design doc 47). */
export function swapReasonText(reason: SwapReason): string {
  switch (reason.kind) {
    case "ratingGain":
      return "Fits the deck better";
    case "fillsRole":
      return `Fills ${TAG_LABELS[reason.tag]}`;
    case "preservesRole":
      return `Preserves ${TAG_LABELS[reason.tag]}`;
    case "similarEffect":
      return `${reason.closeness === "close" ? "Does nearly the same thing" : "Does a similar thing"}${reason.sameManaValue ? " for the same mana" : ""}`;
    case "fixesOverBracket":
      return `Fixes bracket ${reason.target} limit`;
    case "fixesNotOwned":
      return "Replaces an unowned card";
    case "lowersCurve":
      return `Lowers curve (${reason.cutMv} → ${reason.addMv} MV)`;
    default:
      return assertNever(reason);
  }
}

const COLOR_NAMES: Readonly<Record<string, string>> = {
  W: "white",
  U: "blue",
  B: "black",
  R: "red",
  G: "green",
  C: "colorless",
};

/** "white and blue" from ["W", "U"]. */
function colorList(colors: readonly string[]): string {
  const names = colors.map((color) => COLOR_NAMES[color] ?? color);
  return names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Why the land target moved, in words (design doc 35). */
export function landTargetReasonText(reason: LandTargetReason): string {
  switch (reason.kind) {
    case "base":
      return `${reason.lands} is the usual count`;
    case "lowCurve":
      return `${reason.change}: a low curve (average ${reason.averageManaValue.toFixed(1)})`;
    case "highCurve":
      return `+${reason.change}: a high curve (average ${reason.averageManaValue.toFixed(1)})`;
    case "manyManaSources":
      return `${reason.change}: ${reason.sources} other mana sources`;
    case "profile":
      return `${reason.lands} from deck profile`;
    default:
      return assertNever(reason);
  }
}

/** Why a land is in the plan, in words (design doc 35). */
export function landReasonText(reason: LandReason): string {
  switch (reason.kind) {
    case "fixes":
      return `makes ${colorList(reason.colors)}, which the deck is short of`;
    case "untapped":
      return "enters untapped";
    case "utility":
      return `also ${[
        ...reason.roles.map((role) => TAG_LABELS[role].toLowerCase()),
        ...reason.themes.map((theme) => THEME_LABELS[theme].toLowerCase()),
      ].join(", ")}`;
    case "drawback":
      return reason.note;
    case "basic":
      return `a basic for ${COLOR_NAMES[reason.color]} sources`;
    default:
      return assertNever(reason);
  }
}

/** What a commander's text leads, in words (design doc 36): "Tokens, Rabbits, Flying". */
export function planText(plan: CommanderPlan): string {
  return [
    ...plan.themes.map((theme) => THEME_LABELS[theme]),
    ...plan.tribes.map(plural),
    ...plan.keywords,
  ].join(", ");
}

/** Why a spell is in a draft, in words (design doc 37). */
export function draftReasonText(reason: DraftReason): string {
  if (reason.kind === "curve") {
    return `${curveSlotLabel(reason.slot)} mana curve slot`;
  }
  return reasonText(reason);
}
