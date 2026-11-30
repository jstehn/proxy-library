import { RARITIES } from "@/shared/mtg";
import {
  selectBulkToSell,
  type BulkSellCandidateStack,
  type BulkSellLine,
  type DeckUsage,
} from "./bulk-sell";

// Pure rules for staging duplicate cards into the sell cart (functional core).

export type DuplicateCandidateStack = BulkSellCandidateStack;
export type { DeckUsage };

export type DuplicateSelectionOptions = Readonly<{
  keep: number;
  protectInDecks: boolean;
  keepFoils: boolean;
  maxLines: number;
  maxQuantity: number;
}>;

export type DuplicateSellLine = BulkSellLine;

export type DuplicateSelection = Readonly<{
  items: DuplicateSellLine[];
  skippedUnpriced: number;
}>;

/**
 * Decides which extra copies from a player's stacks can be staged for sale, respecting `keep`,
 * deck protection, foil preservation, and the store's current buylist rate.
 */
export function selectDuplicatesToSell(
  stacks: readonly DuplicateCandidateStack[],
  decksByPrinting: ReadonlyMap<string, readonly DeckUsage[]>,
  buylistRateBps: number,
  options: DuplicateSelectionOptions,
): DuplicateSelection {
  const preview = selectBulkToSell(stacks, decksByPrinting, buylistRateBps, {
    keep: options.keep,
    rarities: RARITIES,
    maxMarketCents: null,
    setCode: null,
    protectInDecks: options.protectInDecks,
    keepFoils: options.keepFoils,
    maxLines: options.maxLines,
    maxQuantity: options.maxQuantity,
  });

  return {
    items: preview.items,
    skippedUnpriced: preview.skippedUnpriced,
  };
}
