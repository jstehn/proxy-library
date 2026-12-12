// Pluggable buylist analyzer & edit-preview budget delta (design doc 80 §4.3 #3).
import { isPlayed, type DeckLine } from "@/modules/decks/core/client";
import { Cents } from "@/shared/kernel";
import type { DeckAnalysisContext, DeckAnalyzer } from "./analyzer";

export type BuylistItem = Readonly<{
  name: string;
  missing: number;
  ownedGame: number;
  ownedReal: number;
  cheapestPriceCents: number | null;
  subtotalCents: number | null;
}>;

export type WishlistImportItem = Readonly<{
  card: string;
  quantity: number;
  printing: "any";
  finish: "cheapest";
  note: string;
}>;

export type BuylistAnalysis = Readonly<{
  ownershipSource: "game_and_real" | "game_only";
  totalMissingCards: number;
  totalUniqueCards: number;
  totalCostCents: number;
  totalCostText: string;
  unpricedCards: number;
  items: readonly BuylistItem[];
  next?: number;
  /** Ready-to-pass payload for `manage_wishlist` (action: 'add'). */
  wishlistPayload: Readonly<{
    action: "add";
    wishes: readonly WishlistImportItem[];
  }>;
}>;

export type PriceCapFlag = Readonly<{
  card: string;
  priceCents: number;
  capCents: number;
}>;

export type BuylistPreviewDelta = Readonly<{
  /** Compact one-line delta, e.g. "+3 cards, +$2.54, total 27 / $183.00". */
  summary: string;
  cardsDelta: number;
  costDeltaCents: number;
  totalCards: number;
  totalCostCents: number;
  overPriceCap?: readonly PriceCapFlag[];
}>;

const DEFAULT_BUYLIST_CAP = 15;

function ownedGameCopies(line: DeckLine, usesRealCards: boolean): number {
  return usesRealCards ? Math.max(0, line.owned - line.ownedReal) : line.owned;
}

function summarizeBuylistLines(lines: readonly DeckLine[], usesRealCards: boolean) {
  const byOracle = new Map<string, { line: DeckLine; needed: number }>();
  for (const line of lines) {
    if (!isPlayed(line.board)) continue;
    const existing = byOracle.get(line.oracleId);
    if (existing) {
      existing.needed += line.quantity;
    } else {
      byOracle.set(line.oracleId, { line, needed: line.quantity });
    }
  }

  const items: BuylistItem[] = [];
  let totalMissingCards = 0;
  let totalCostCents = 0;
  let unpricedCards = 0;

  for (const { line, needed } of byOracle.values()) {
    const missing = Math.max(0, needed - line.owned);
    if (missing === 0) continue;
    totalMissingCards += missing;
    const unit = line.cheapestPriceCents;
    const subtotal = unit !== null ? unit * missing : null;
    if (subtotal !== null) {
      totalCostCents += subtotal;
    } else {
      unpricedCards += missing;
    }
    items.push({
      name: line.name,
      missing,
      ownedGame: ownedGameCopies(line, usesRealCards),
      ownedReal: line.ownedReal,
      cheapestPriceCents: unit,
      subtotalCents: subtotal,
    });
  }

  items.sort(
    (left, right) =>
      (right.cheapestPriceCents ?? -1) - (left.cheapestPriceCents ?? -1) ||
      left.name.localeCompare(right.name),
  );

  return { items, totalMissingCards, totalCostCents, unpricedCards };
}

/** Pluggable `buylist` analyzer for `get_deck include: ['buylist']`. Factual (not heuristic). */
export const buylistAnalyzer: DeckAnalyzer<"buylist", BuylistAnalysis> = {
  name: "buylist",
  kind: "factual",
  analyze(context: DeckAnalysisContext): BuylistAnalysis {
    const { view } = context.overview;
    const usesRealCards = view.deck.usesRealCards;
    const { items, totalMissingCards, totalCostCents, unpricedCards } = summarizeBuylistLines(
      view.lines,
      usesRealCards,
    );

    const limit = context.options?.limit ?? DEFAULT_BUYLIST_CAP;
    const offset = Math.max(0, context.options?.cursor ?? 0);
    const page = items.slice(offset, offset + limit);
    const next = offset + page.length < items.length ? offset + page.length : undefined;

    const wishes: WishlistImportItem[] = items.slice(0, 50).map((item) => ({
      card: item.name,
      quantity: item.missing,
      printing: "any",
      finish: "cheapest",
      note: view.deck.name,
    }));

    return {
      ownershipSource: usesRealCards ? "game_and_real" : "game_only",
      totalMissingCards,
      totalUniqueCards: items.length,
      totalCostCents,
      totalCostText: Cents.format(Cents.of(totalCostCents)),
      unpricedCards,
      items: page,
      ...(next !== undefined ? { next } : {}),
      wishlistPayload: {
        action: "add",
        wishes,
      },
    };
  },
};

function signedNumber(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

function signedCents(cents: number): string {
  const formatted = Cents.format(Cents.of(Math.abs(cents)));
  return cents >= 0 ? `+${formatted}` : `-${formatted}`;
}

/** Compute compact buy-list delta and price-cap flags for an `edit_deck` preview. */
export function computeBuylistDelta(
  beforeLines: readonly DeckLine[],
  afterLines: readonly DeckLine[],
  quantityChanges: ReadonlyArray<
    Readonly<{ oracleId: string; name: string; beforeQuantity: number; afterQuantity: number }>
  >,
  usesRealCards: boolean,
  maxCardPriceCents: number | null | undefined,
): BuylistPreviewDelta {
  const before = summarizeBuylistLines(beforeLines, usesRealCards);
  const after = summarizeBuylistLines(afterLines, usesRealCards);
  const cardsDelta = after.totalMissingCards - before.totalMissingCards;
  const costDeltaCents = after.totalCostCents - before.totalCostCents;

  const afterByOracle = new Map(afterLines.map((line) => [line.oracleId, line]));
  const overPriceCap: PriceCapFlag[] = [];
  if (maxCardPriceCents !== null && maxCardPriceCents !== undefined && maxCardPriceCents > 0) {
    for (const change of quantityChanges) {
      if (change.afterQuantity <= change.beforeQuantity) continue;
      const line = afterByOracle.get(change.oracleId);
      const price = line?.cheapestPriceCents ?? line?.priceCents ?? null;
      if (price !== null && price > maxCardPriceCents) {
        overPriceCap.push({
          card: change.name,
          priceCents: price,
          capCents: maxCardPriceCents,
        });
      }
    }
  }

  const totalText = Cents.format(Cents.of(after.totalCostCents));
  const summary = `${signedNumber(cardsDelta)} cards, ${signedCents(costDeltaCents)}, total ${after.totalMissingCards} / ${totalText}`;

  return {
    summary,
    cardsDelta,
    costDeltaCents,
    totalCards: after.totalMissingCards,
    totalCostCents: after.totalCostCents,
    ...(overPriceCap.length > 0 ? { overPriceCap } : {}),
  };
}
