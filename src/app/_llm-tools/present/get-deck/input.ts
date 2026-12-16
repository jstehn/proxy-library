import {
  type Board,
  type DeckFacts,
  type DeckOverview,
  type CastReport,
  type DeckSignals,
  type ManaBasePlanWithCastability,
} from "@/modules/decks";
import type { DeckRevisionDiff } from "../../deck-revisions";
import {
  bracketWarningText,
  estimateLabel,
  findingWithCards,
  uncheckedText,
} from "@/app/decks/labels";

// What get_deck says (design doc 61, section 5a); these functions only reshape what the
// capabilities answered, and never query.

/** The public get_deck input, as the shaping needs it. */
export type PresentInput = Readonly<{
  view: "compact" | "full";
  includeText: boolean;
  include: readonly string[];
  primerSection?: string;
  cards?: readonly string[];
  boards?: readonly Board[];
  fields?: readonly string[];
  knownCards?: readonly string[];
  cursor?: number;
}>;

/** What the get_deck binding's call collected. */
export type GetDeckAnswer =
  | Readonly<{ unchanged: true }>
  | Readonly<{
      unchanged?: false;
      overview: DeckOverview;
      /** Compact diff when `sinceFingerprint` matched a known prior revision. */
      revisionDiff?: DeckRevisionDiff;
      /** Set when `sinceFingerprint` was passed but not found in server revision history. */
      sinceFingerprintNotFound?: boolean;
      facts?: DeckFacts;
      signals?: DeckSignals;
      manaPlan?: ManaBasePlanWithCastability;
      /** The commander's cast-by-turn curve (first page of a deck with a commander). */
      commanderCast?: CastReport;
      /** Optional salt scores by oracleId when fields includes 'salt'. */
      saltByOracleId?: ReadonlyMap<string, number | null>;
      /** Results from pluggable DeckAnalyzers keyed by analyzer name. */
      analyzers?: Readonly<Record<string, unknown>>;
    }>;

/** The bracket as get_deck reports it (design doc 31). Null outside Commander. */
export function bracketView(report: DeckOverview["bracket"]) {
  if (report === null) return null;
  const { estimate, warning, reasons, target } = report;
  return {
    target,
    floor: estimate.floor,
    range: estimate.range,
    summary: `${estimateLabel(estimate)} (at least, from the cards)`,
    gameChangers: estimate.gameChangers,
    fastMana: estimate.fastMana,
    findings: estimate.findings.map((finding, idx) => ({
      rule: finding.rule,
      count: finding.count,
      forces: finding.forces,
      threshold: reasons[idx]?.threshold,
      cards: finding.cards,
      text: findingWithCards(finding),
    })),
    overTarget: warning === null ? null : bracketWarningText(warning),
    unchecked: uncheckedText(estimate.unchecked),
  };
}
