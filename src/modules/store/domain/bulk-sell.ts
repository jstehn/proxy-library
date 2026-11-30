import { Cents } from "@/shared/kernel";
import { RARITIES, type Finish, type Rarity } from "@/shared/mtg";
import { payoutPerCopy } from "./singles";

// Pure rules for bulk-selling cards with a payout preview (functional core).

export type BulkSellCandidateStack = Readonly<{
  printingId: string;
  finish: Finish;
  quantity: number;
  name: string;
  setCode: string;
  collectorNumber: string;
  rarity: string;
  marketCents: number | null;
}>;

export type DeckUsage = Readonly<{
  name: string;
  quantity: number;
}>;

export type BulkSellCriteria = Readonly<{
  keep: number;
  rarities: readonly Rarity[];
  maxMarketCents: number | null;
  setCode: string | null;
  protectInDecks: boolean;
  keepFoils: boolean;
  maxLines: number;
  maxQuantity: number;
}>;

export type BulkSellLine = Readonly<{
  printingId: string;
  finish: Finish;
  name: string;
  setCode: string;
  collectorNumber: string;
  rarity: string;
  owned: number;
  quantity: number;
  unitPayoutCents: number;
  deckNote?: string;
}>;

export type BulkSellRaritySummary = Readonly<{
  rarity: Rarity;
  copies: number;
  payoutCents: number;
}>;

export type BulkSellPreview = Readonly<{
  items: BulkSellLine[];
  totalCopies: number;
  totalPayoutCents: number;
  byRarity: BulkSellRaritySummary[];
  skippedUnpriced: number;
  skippedOverCap: number;
  protectedByDecks: number;
  truncatedCount: number;
}>;

export type BulkSellPresetId = "duplicates" | "bulk-commons-uncommons" | "all-bulk-under-1";

export type BulkSellPreset = Readonly<{
  id: BulkSellPresetId;
  label: string;
  description: string;
  criteria: Omit<BulkSellCriteria, "maxLines" | "maxQuantity">;
}>;

export const BULK_SELL_PRESETS: readonly BulkSellPreset[] = [
  {
    id: "bulk-commons-uncommons",
    label: "Bulk commons & uncommons",
    description: "Keep a playset (4) and deck copies; sell nonfoil C/U up to $0.50 market.",
    criteria: {
      keep: 4,
      rarities: ["common", "uncommon"],
      maxMarketCents: 50,
      setCode: null,
      protectInDecks: true,
      keepFoils: true,
    },
  },
  {
    id: "all-bulk-under-1",
    label: "All bulk under $1.00",
    description: "Sell all nonfoil copies under $1.00 market, protecting cards in decks.",
    criteria: {
      keep: 0,
      rarities: [...RARITIES],
      maxMarketCents: 100,
      setCode: null,
      protectInDecks: true,
      keepFoils: true,
    },
  },
  {
    id: "duplicates",
    label: "Excess duplicates",
    description: "Keep 1 copy of every card (plus deck copies) regardless of price.",
    criteria: {
      keep: 1,
      rarities: [...RARITIES],
      maxMarketCents: null,
      setCode: null,
      protectInDecks: true,
      keepFoils: false,
    },
  },
];

function summarizeByRarity(items: readonly BulkSellLine[]): BulkSellRaritySummary[] {
  const totals = new Map<Rarity, { copies: number; payoutCents: number }>();
  for (const rarity of RARITIES) {
    totals.set(rarity, { copies: 0, payoutCents: 0 });
  }
  for (const item of items) {
    const entry = totals.get(item.rarity as Rarity);
    if (!entry) continue;
    entry.copies += item.quantity;
    entry.payoutCents += item.unitPayoutCents * item.quantity;
  }
  return RARITIES.flatMap((rarity) => {
    const entry = totals.get(rarity);
    if (!entry || entry.copies === 0) return [];
    return [{ rarity, copies: entry.copies, payoutCents: entry.payoutCents }];
  });
}

/**
 * Computes which stacks and quantities match `criteria`, respecting deck protection, foil
 * preservation, rarity/set/price caps, and `maxLines` batching.
 */
export function selectBulkToSell(
  stacks: readonly BulkSellCandidateStack[],
  decksByPrinting: ReadonlyMap<string, readonly DeckUsage[]>,
  buylistRateBps: number,
  criteria: BulkSellCriteria,
): BulkSellPreview {
  if (buylistRateBps <= 0 || stacks.length === 0 || criteria.rarities.length === 0) {
    return {
      items: [],
      totalCopies: 0,
      totalPayoutCents: 0,
      byRarity: [],
      skippedUnpriced: 0,
      skippedOverCap: 0,
      protectedByDecks: 0,
      truncatedCount: 0,
    };
  }

  const allowedRarities = new Set<string>(criteria.rarities);
  const normalizedSet = criteria.setCode ? criteria.setCode.toLowerCase() : null;
  const matched: BulkSellLine[] = [];
  let skippedUnpriced = 0;
  let skippedOverCap = 0;
  let protectedByDecks = 0;

  for (const stack of stacks) {
    if (criteria.keepFoils && stack.finish !== "nonfoil") continue;
    if (!allowedRarities.has(stack.rarity)) continue;
    if (normalizedSet !== null && stack.setCode.toLowerCase() !== normalizedSet) continue;

    const decks = decksByPrinting.get(stack.printingId) ?? [];
    const copiesInDecks = decks.reduce((sum, deck) => sum + deck.quantity, 0);
    const reserved = criteria.protectInDecks
      ? Math.max(criteria.keep, copiesInDecks)
      : criteria.keep;

    if (criteria.protectInDecks && copiesInDecks > criteria.keep) {
      protectedByDecks += Math.min(stack.quantity, copiesInDecks) - criteria.keep;
    }

    const sellQuantity = Math.min(stack.quantity - reserved, criteria.maxQuantity);
    if (sellQuantity <= 0) continue;

    if (stack.marketCents === null) {
      skippedUnpriced += 1;
      continue;
    }
    if (criteria.maxMarketCents !== null && stack.marketCents > criteria.maxMarketCents) {
      skippedOverCap += 1;
      continue;
    }

    const unitPayoutCents = Number(payoutPerCopy(Cents.of(stack.marketCents), buylistRateBps));
    if (unitPayoutCents <= 0) {
      skippedUnpriced += 1;
      continue;
    }

    const deckNote =
      decks.length > 0
        ? `In: ${decks.map((deck) => `${deck.name} (${deck.quantity})`).join(", ")}`
        : undefined;

    matched.push({
      printingId: stack.printingId,
      finish: stack.finish,
      name: stack.name,
      setCode: stack.setCode,
      collectorNumber: stack.collectorNumber,
      rarity: stack.rarity,
      owned: stack.quantity,
      quantity: sellQuantity,
      unitPayoutCents,
      deckNote,
    });
  }

  const items = matched.slice(0, criteria.maxLines);
  const truncatedCount = Math.max(0, matched.length - items.length);
  const totalCopies = items.reduce((sum, item) => sum + item.quantity, 0);
  const totalPayoutCents = items.reduce(
    (sum, item) => sum + item.unitPayoutCents * item.quantity,
    0,
  );

  return {
    items,
    totalCopies,
    totalPayoutCents,
    byRarity: summarizeByRarity(items),
    skippedUnpriced,
    skippedOverCap,
    protectedByDecks,
    truncatedCount,
  };
}
