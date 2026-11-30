import { describe, expect, it } from "vitest";
import { RARITIES } from "@/shared/mtg";
import {
  BULK_SELL_PRESETS,
  selectBulkToSell,
  type BulkSellCandidateStack,
  type BulkSellCriteria,
} from "./bulk-sell";

function stack(overrides: Partial<BulkSellCandidateStack> = {}): BulkSellCandidateStack {
  return {
    printingId: "p-1",
    finish: "nonfoil",
    quantity: 5,
    name: "Llanowar Elves",
    setCode: "FDN",
    collectorNumber: "1",
    rarity: "common",
    marketCents: 20,
    ...overrides,
  };
}

function baseCriteria(overrides: Partial<BulkSellCriteria> = {}): BulkSellCriteria {
  return {
    keep: 0,
    rarities: [...RARITIES],
    maxMarketCents: null,
    setCode: null,
    protectInDecks: true,
    keepFoils: true,
    maxLines: 500,
    maxQuantity: 999,
    ...overrides,
  };
}

describe("selectBulkToSell", () => {
  it("filters by rarity, maxMarketCents, setCode, and keepFoils", () => {
    const stacks = [
      stack({ printingId: "c1", rarity: "common", setCode: "FDN", marketCents: 20, quantity: 3 }),
      stack({ printingId: "u1", rarity: "uncommon", setCode: "FDN", marketCents: 50, quantity: 2 }),
      stack({ printingId: "r1", rarity: "rare", setCode: "FDN", marketCents: 30, quantity: 2 }),
      stack({ printingId: "c2", rarity: "common", setCode: "FDN", marketCents: 120, quantity: 4 }),
      stack({ printingId: "c3", rarity: "common", setCode: "BLB", marketCents: 20, quantity: 2 }),
      stack({
        printingId: "f1",
        rarity: "common",
        setCode: "FDN",
        finish: "foil",
        marketCents: 20,
        quantity: 2,
      }),
    ];

    const preview = selectBulkToSell(
      stacks,
      new Map(),
      5000,
      baseCriteria({
        rarities: ["common", "uncommon"],
        maxMarketCents: 50,
        setCode: "fdn",
        keepFoils: true,
      }),
    );

    expect(preview.items.map((item) => [item.printingId, item.quantity])).toEqual([
      ["c1", 3],
      ["u1", 2],
    ]);
    expect(preview.skippedOverCap).toBe(1); // c2 ($1.20 > $0.50)
    expect(preview.totalCopies).toBe(5);
    expect(preview.totalPayoutCents).toBe(3 * 10 + 2 * 25);
    expect(preview.byRarity).toEqual([
      { rarity: "common", copies: 3, payoutCents: 30 },
      { rarity: "uncommon", copies: 2, payoutCents: 50 },
    ]);
  });

  it("protects copies in decks and counts protectedByDecks", () => {
    const stacks = [stack({ printingId: "sol", name: "Sol Ring", quantity: 5, marketCents: 100 })];
    const decks = new Map([["sol", [{ name: "Bumbleflower", quantity: 2 }]]]);

    const preview = selectBulkToSell(
      stacks,
      decks,
      5000,
      baseCriteria({ keep: 1, protectInDecks: true }),
    );

    expect(preview.items).toHaveLength(1);
    expect(preview.items[0].quantity).toBe(3); // 5 owned - 2 in deck
    expect(preview.protectedByDecks).toBe(1); // 2 in deck - keep 1 = 1 extra protected
    expect(preview.items[0].deckNote).toBe("In: Bumbleflower (2)");
  });

  it("caps preview at maxLines and reports truncatedCount without inflating totals", () => {
    const stacks = [
      stack({ printingId: "a", marketCents: 40, quantity: 2 }),
      stack({ printingId: "b", marketCents: 40, quantity: 3 }),
      stack({ printingId: "c", marketCents: 40, quantity: 4 }),
    ];

    const preview = selectBulkToSell(stacks, new Map(), 5000, baseCriteria({ maxLines: 2 }));

    expect(preview.items.map((item) => item.printingId)).toEqual(["a", "b"]);
    expect(preview.truncatedCount).toBe(1);
    expect(preview.totalCopies).toBe(5);
    expect(preview.totalPayoutCents).toBe(5 * 20);
  });

  it("ships valid presets covering bulk commons/uncommons, under $1, and duplicates", () => {
    expect(BULK_SELL_PRESETS.map((preset) => preset.id)).toEqual([
      "bulk-commons-uncommons",
      "all-bulk-under-1",
      "duplicates",
    ]);
  });
});
