import type { ScryfallRuling } from "@/modules/catalog";
import type {
  BuylistPreviewDelta,
  DeckChangePreview,
  DeckProblem,
  PreviewCastCurves,
  PreviewWarning,
  SaltPreviewDelta,
} from "@/modules/decks";
import {
  bracketWarningText,
  estimateLabel,
  findingWithCards,
  problemText,
  TAG_LABELS,
} from "@/app/decks/labels";
import { dedupeCardText, makeKnownCardSet } from "../token-budget";
import { money } from "../tool";

const roundTwo = (value: number) => Math.round(value * 100) / 100;

function summarizeRemainingProblems(problems: readonly DeckProblem[]): string[] {
  const nonShort = problems.filter((p) => p.kind !== "Short").map(problemText);
  const shortCount = problems.length - nonShort.length;
  if (shortCount <= 5) return problems.map(problemText);
  return [...nonShort, `${shortCount} short card(s) (see shortTotal / deck_facts)`];
}

export type PresentChangePreviewOptions = Readonly<{
  saved: boolean;
  fingerprint: string;
  textFor?: "added" | "all" | "none";
  knownCards?: readonly string[];
  textByOracleId?: ReadonlyMap<string, string>;
  rulingsByOracleId?: ReadonlyMap<string, readonly ScryfallRuling[]>;
  saltDelta?: SaltPreviewDelta | null;
  buylistDelta?: BuylistPreviewDelta | null;
}>;

/** The dry run (or the saved changes) as the model reads it: diff-only, with deltas and opt-in text. */
export function presentChangePreview(
  preview: DeckChangePreview,
  options: PresentChangePreviewOptions,
) {
  const quantityChanges = preview.changes.filter(
    (change) => change.beforeQuantity !== change.afterQuantity,
  );
  const metadataOnlyCount = preview.changes.length - quantityChanges.length;

  // Token rule 3: metadata/notes-only edits collapse into a single summary count (< 300 tokens).
  if (quantityChanges.length === 0) {
    return {
      deck: preview.deck,
      saved: options.saved,
      fingerprint: options.fingerprint,
      metadataUpdated: `${metadataOnlyCount} notes/metadata updated`,
    };
  }

  const textFor = options.textFor ?? "none";
  const knownCards = makeKnownCardSet(options.knownCards);

  return {
    deck: preview.deck,
    format: preview.format,
    targetSize: preview.targetSize,
    saved: options.saved,
    fingerprint: options.fingerprint,
    changes: quantityChanges.map((change) => {
      const isAdded = change.afterQuantity > change.beforeQuantity;
      const wantsText = textFor === "all" || (textFor === "added" && isAdded);
      const rawText = wantsText ? options.textByOracleId?.get(change.oracleId) : undefined;
      const text = wantsText ? dedupeCardText(change.name, rawText, knownCards) : undefined;
      const rawRulings = isAdded ? options.rulingsByOracleId?.get(change.oracleId) : undefined;
      const rulings =
        rawRulings && rawRulings.length > 0 && !knownCards.has(change.name.trim().toLowerCase())
          ? rawRulings.map((ruling) => `${ruling.publishedAt}: ${ruling.comment}`)
          : undefined;
      return {
        card: change.name,
        board: change.board,
        before: change.beforeQuantity,
        after: change.afterQuantity,
        ...(text !== undefined ? { text } : {}),
        ...(rulings !== undefined ? { rulings } : {}),
      };
    }),
    ...(metadataOnlyCount > 0
      ? { metadataUpdated: `${metadataOnlyCount} notes/metadata updated` }
      : {}),
    before: {
      cardCount: preview.before.stats.cardCount,
      lands: preview.before.stats.lands,
      otherManaSources: preview.before.stats.otherManaSources,
      averageManaValue: roundTwo(preview.before.stats.averageManaValue),
      curve: preview.before.stats.curve,
      pips: preview.before.stats.pips,
      sources: preview.before.stats.sources,
      value: money(preview.before.stats.priceCents),
      cheapestValue: money(preview.before.stats.cheapestPriceCents),
      shortTotal: preview.before.shortTotal,
    },
    after: {
      cardCount: preview.after.stats.cardCount,
      lands: preview.after.stats.lands,
      otherManaSources: preview.after.stats.otherManaSources,
      averageManaValue: roundTwo(preview.after.stats.averageManaValue),
      curve: preview.after.stats.curve,
      pips: preview.after.stats.pips,
      sources: preview.after.stats.sources,
      value: money(preview.after.stats.priceCents),
      cheapestValue: money(preview.after.stats.cheapestPriceCents),
      shortTotal: preview.after.shortTotal,
    },
    priceDelta: money(preview.priceDeltaCents),
    ...(options.buylistDelta !== null && options.buylistDelta !== undefined
      ? { buylistDelta: options.buylistDelta }
      : {}),
    ...(options.saltDelta !== null && options.saltDelta !== undefined
      ? { saltDelta: options.saltDelta }
      : {}),
    roles: preview.roles
      .filter((role) => role.before !== role.after || role.target !== null)
      .map((role) => ({
        role: role.tag,
        label: TAG_LABELS[role.tag],
        before: role.before,
        after: role.after,
        target: role.target,
        ...(role.added.length > 0 ? { added: role.added } : {}),
        ...(role.removed.length > 0 ? { removed: role.removed } : {}),
      })),
    newlyMetRoles: preview.newlyMetRoles,
    newlyMissedRoles: preview.newlyMissedRoles,
    problems: {
      added: preview.problems.added.map(problemText),
      resolved: preview.problems.resolved.map(problemText),
      remaining: summarizeRemainingProblems(preview.problems.remaining),
    },
    newlyShort: preview.newlyShort.map((short) => ({
      card: short.name,
      needed: short.needed,
      owned: short.owned,
      missing: short.needed - short.owned,
    })),
    bracket:
      preview.bracket.before === null || preview.bracket.after === null
        ? null
        : {
            target: preview.targetBracket,
            before: estimateLabel(preview.bracket.before),
            after: estimateLabel(preview.bracket.after),
            findingsAfter: preview.bracket.after.findings.map(findingWithCards),
            overTargetAfter:
              preview.bracket.warningAfter === null
                ? null
                : bracketWarningText(preview.bracket.warningAfter),
          },
  };
}

/** What a change does to the deck's key cards and avoid cards, as sentences. */
export function presentPreviewWarnings(warnings: readonly PreviewWarning[]): string[] {
  return warnings.map((warning) => {
    const reason = warning.reason === null ? "" : ` — ${warning.reason}`;
    if (warning.kind === "KeyCardCut") {
      return `Cutting ${warning.pinned ? "pinned " : ""}keyCard: ${warning.card} (${warning.board} ${warning.before} -> ${warning.after})${reason}`;
    }
    return `Adding avoid card: ${warning.card}${reason}`;
  });
}

/**
 * The cast-by-turn curves of a preview as the model reads them: per card the percent chance of
 * having cast it by turn 1, 2, … before and after, and the change. Measured by simulation: a change
 * smaller than `marginPct` points is noise (design doc 72).
 */
export function presentCastCurves(curves: PreviewCastCurves) {
  return {
    runs: curves.runs,
    marginPct: curves.marginPct,
    onTheDraw: curves.onTheDraw,
    cards: curves.cards.map((card) => ({
      card: card.card,
      before: card.before,
      after: card.after,
      change: card.delta,
      medianTurn: { before: card.medianBefore, after: card.medianAfter },
      ...(card.withinNoise ? { note: "within the margin of error: no clear change" } : {}),
    })),
  };
}
