"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { PrintingId } from "@/modules/catalog";
import {
  MAX_SELL_LINES,
  MAX_SELL_QUANTITY,
  describeSellListError,
  payoutPerCopy,
  selectBulkToSell,
  selectDuplicatesToSell,
  type BulkSellPreview,
  type DuplicateSellLine,
} from "@/modules/store";
import { readPage } from "@/server/page-instance";
import { Cents } from "@/shared/kernel";
import { FinishSchema, RaritySchema } from "@/shared/mtg";
import { revalidateHeader } from "@/app/paths";

export type SellCartItem = DuplicateSellLine;

const FindDuplicatesInput = z.object({
  keep: z.number().int().min(1).max(4),
  protectInDecks: z.boolean(),
  keepFoils: z.boolean(),
});

type FindDuplicatesResult = Readonly<{
  items: SellCartItem[];
  skippedUnpriced: number;
  buylistRateBps: number;
}>;

/** Finds all sellable duplicate copies across the player's game collection. */
export async function findDuplicatesToSellAction(
  input: z.input<typeof FindDuplicatesInput>,
): Promise<FindDuplicatesResult> {
  const { actor, reads } = await readPage();
  const parsed = FindDuplicatesInput.safeParse(input);
  if (!parsed.success) {
    return { items: [], skippedUnpriced: 0, buylistRateBps: 0 };
  }
  const { keep, protectInDecks, keepFoils } = parsed.data;

  const [stacks, rateBps] = await Promise.all([
    reads.collection.duplicateStacks(actor, keep),
    reads.store.buylistRate(),
  ]);

  if (rateBps === 0 || stacks.length === 0) {
    return { items: [], skippedUnpriced: 0, buylistRateBps: rateBps };
  }

  const decksByPrinting = await reads.decks.decksUsing(
    actor,
    stacks.map((stack) => stack.printingId),
  );

  const selection = selectDuplicatesToSell(stacks, decksByPrinting, rateBps, {
    keep,
    protectInDecks,
    keepFoils,
    maxLines: MAX_SELL_LINES,
    maxQuantity: MAX_SELL_QUANTITY,
  });

  return {
    ...selection,
    buylistRateBps: rateBps,
  };
}

const PreviewBulkSellInput = z.object({
  keep: z.number().int().min(0).max(4),
  rarities: z.array(RaritySchema),
  maxMarketCents: z.number().int().min(1).max(100_000).nullable(),
  setCode: z.string().max(16).nullable(),
  protectInDecks: z.boolean(),
  keepFoils: z.boolean(),
});

type PreviewBulkSellResult = Readonly<{
  preview: BulkSellPreview;
  buylistRateBps: number;
}>;

const EMPTY_PREVIEW: BulkSellPreview = {
  items: [],
  totalCopies: 0,
  totalPayoutCents: 0,
  byRarity: [],
  skippedUnpriced: 0,
  skippedOverCap: 0,
  protectedByDecks: 0,
  truncatedCount: 0,
};

/** Previews which cards match the bulk-sell criteria and their current buylist payout. */
export async function previewBulkSellAction(
  input: z.input<typeof PreviewBulkSellInput>,
): Promise<PreviewBulkSellResult> {
  const { actor, reads } = await readPage();
  const parsed = PreviewBulkSellInput.safeParse(input);
  if (!parsed.success) {
    return { preview: EMPTY_PREVIEW, buylistRateBps: 0 };
  }
  const criteria = parsed.data;

  const [stacks, rateBps] = await Promise.all([
    reads.collection.bulkSellCandidates(actor, criteria.keep),
    reads.store.buylistRate(),
  ]);

  if (rateBps === 0 || stacks.length === 0 || criteria.rarities.length === 0) {
    return { preview: EMPTY_PREVIEW, buylistRateBps: rateBps };
  }

  const decksByPrinting = await reads.decks.decksUsing(
    actor,
    stacks.map((stack) => stack.printingId),
  );

  const preview = selectBulkToSell(stacks, decksByPrinting, rateBps, {
    ...criteria,
    maxLines: MAX_SELL_LINES,
    maxQuantity: MAX_SELL_QUANTITY,
  });

  return { preview, buylistRateBps: rateBps };
}

const RefreshCartInput = z.object({
  lines: z
    .array(
      z.object({
        printingId: z.string().min(1).max(64),
        finish: FinishSchema,
        quantity: z.number().int().min(1).max(MAX_SELL_QUANTITY),
      }),
    )
    .max(MAX_SELL_LINES),
});

type RefreshSellCartResult = Readonly<{
  items: SellCartItem[];
  removedCount: number;
}>;

/** Re-prices staged sell-cart items against live market prices and current owned counts. */
export async function refreshSellCartAction(
  input: z.input<typeof RefreshCartInput>,
): Promise<RefreshSellCartResult> {
  const { actor, reads } = await readPage();
  const parsed = RefreshCartInput.safeParse(input);
  if (!parsed.success || parsed.data.lines.length === 0) {
    return { items: [], removedCount: 0 };
  }

  const [stacks, rateBps] = await Promise.all([
    reads.collection.bulkSellCandidates(actor, 0),
    reads.store.buylistRate(),
  ]);

  if (rateBps === 0) {
    return { items: [], removedCount: parsed.data.lines.length };
  }

  const stackByKey = new Map(stacks.map((stack) => [`${stack.printingId}/${stack.finish}`, stack]));
  const decksByPrinting = await reads.decks.decksUsing(
    actor,
    parsed.data.lines.map((line) => line.printingId),
  );

  const items: SellCartItem[] = [];
  let removedCount = 0;

  for (const line of parsed.data.lines) {
    const stack = stackByKey.get(`${line.printingId}/${line.finish}`);
    if (!stack || stack.marketCents === null) {
      removedCount += 1;
      continue;
    }
    const unitPayoutCents = Number(payoutPerCopy(Cents.of(stack.marketCents), rateBps));
    if (unitPayoutCents <= 0) {
      removedCount += 1;
      continue;
    }
    const decks = decksByPrinting.get(stack.printingId) ?? [];
    const deckNote =
      decks.length > 0
        ? `In: ${decks.map((deck) => `${deck.name} (${deck.quantity})`).join(", ")}`
        : undefined;

    items.push({
      printingId: stack.printingId,
      finish: stack.finish,
      name: stack.name,
      setCode: stack.setCode,
      collectorNumber: stack.collectorNumber,
      rarity: stack.rarity,
      owned: stack.quantity,
      quantity: Math.min(line.quantity, stack.quantity),
      unitPayoutCents,
      deckNote,
    });
  }

  return { items, removedCount };
}

const SellCartInput = z.object({
  lines: z
    .array(
      z.object({
        printingId: z.string().min(1).max(64),
        finish: FinishSchema,
        quantity: z.number().int().min(1).max(MAX_SELL_QUANTITY),
      }),
    )
    .max(MAX_SELL_LINES),
  expectedTotal: z.number().int().min(0),
});

type SellCartResult =
  { ok: true; message: string } | { ok: false; message: string; pricesChanged: boolean };

/** Sells every staged line in one atomic transaction. */
export async function sellCartAction(
  input: z.input<typeof SellCartInput>,
): Promise<SellCartResult> {
  const { actor, capabilities } = await readPage();
  const parsed = SellCartInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: "That sell cart wasn't understood.", pricesChanged: false };
  }

  const result = await capabilities.store.sellList(actor, {
    lines: parsed.data.lines.map((line) => ({
      ...line,
      printingId: PrintingId.of(line.printingId),
    })),
    expectedTotal: Cents.of(parsed.data.expectedTotal),
  });

  if (!result.ok) {
    return {
      ok: false,
      message: describeSellListError(result.error),
      pricesChanged: result.error.kind === "PricesChanged",
    };
  }

  revalidateHeader();
  revalidatePath("/collection");
  const { cards, total } = result.value;
  return {
    ok: true,
    message: `Sold ${cards} ${cards === 1 ? "card" : "cards"} for ${Cents.format(total)}.`,
  };
}
