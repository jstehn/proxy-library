import { testActor } from "@/modules/accounts/testing/actors";
import { beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "@/modules/accounts";
import { isNotable } from "@/modules/activity";
import { SealedProductId, SetCode } from "@/modules/catalog";
import { inMemoryEventRecorder } from "@/modules/activity/testing/fakes";
import { inMemoryCollectionRepository } from "@/modules/collection/game/testing/fakes";
import { inMemoryBoosterSource } from "@/modules/packs/testing/fakes";
import { SAMPLE_BOOSTER, SAMPLE_FACTS } from "@/modules/packs/testing/recipes";
import { err } from "@/shared/kernel";
import { fixedClock, inMemoryUnitOfWork } from "@/shared/kernel/testing";
import { ItemId, type Item } from "../domain/item";
import {
  inMemoryItemRepository,
  inMemoryProductCatalog,
  SAMPLE_DECKS,
  SAMPLE_PRODUCTS,
  sampleProduct,
} from "../testing/fakes";
import { makeInventory } from "./make-inventory";
import {
  openPackForDraft,
  releasePacksForDraft,
  reservePacksForDraft,
} from "./open-pack-for-draft";
import { receiveItems } from "./receive-items";

function actor(id: string): Actor {
  return testActor({ name: id });
}

const jack = actor("jack");
const now = new Date("2026-09-27T12:00:00Z");

let items: ReturnType<typeof inMemoryItemRepository>;
let collection: ReturnType<typeof inMemoryCollectionRepository>;
let services: Parameters<typeof receiveItems>[0];
let events: ReturnType<typeof inMemoryEventRecorder>;
let inventory: ReturnType<typeof makeInventory>;

beforeEach(() => {
  items = inMemoryItemRepository();
  collection = inMemoryCollectionRepository();
  events = inMemoryEventRecorder();
  services = {
    events,
    items,
    collection,
    productCatalog: inMemoryProductCatalog(Object.values(SAMPLE_PRODUCTS), SAMPLE_DECKS),
    boosters: inMemoryBoosterSource([SAMPLE_BOOSTER], SAMPLE_FACTS),
  };
  let seeds = 0;
  inventory = makeInventory({
    unitOfWork: inMemoryUnitOfWork(services),
    clock: fixedClock(now),
    seeds: { newSeed: () => `seed-${++seeds}` },
  });
});

async function give(product: keyof typeof SAMPLE_PRODUCTS, quantity = 1): Promise<Item[]> {
  const result = await receiveItems(services, {
    ownerId: jack.userId,
    productId: SAMPLE_PRODUCTS[product].id,
    quantity,
    origin: "purchase",
    now,
  });
  if (!result.ok) throw new Error("could not give items");
  return result.value;
}

const owned = (printingId: string, finish: "nonfoil" | "foil" = "nonfoil") =>
  collection.quantity(jack.userId, printingId, finish);

describe("receiveItems", () => {
  it("gives one item per copy, collapsing a single pack into a pack", async () => {
    const received = await give("pack", 3);
    expect(received.map((item) => item.content.kind)).toEqual(["pack", "pack", "pack"]);
    expect(received.every((item) => item.status === "unopened")).toBe(true);
  });
});

describe("openItem", () => {
  it("opens a pack: 14 cards into the collection, logged, with the seed stored (rules 6, 7)", async () => {
    const [pack] = await give("pack");
    const result = await inventory.openItem(jack, pack.id);
    if (!result.ok || result.value.kind !== "pack") throw new Error("expected a pack");

    expect(result.value.pack.cards).toHaveLength(14);
    expect(result.value.pack.seed).toBe("seed-1");
    const stored = items.openingOf(pack.id);
    expect(stored).toMatchObject({ kind: "pack", seed: "seed-1" });
    expect(collection.log).toEqual([
      expect.objectContaining({ source: "pack", ref: `item:${pack.id}`, at: now }),
    ]);
    const total = collection.log[0].gains.reduce((sum, gain) => sum + gain.quantity, 0);
    expect(total).toBe(14);
    // The feed hears only about mythics and cards worth $5+ (design doc 11), never a plain rare.
    expect(events.recorded.length).toBeLessThanOrEqual(1);
    for (const { event } of events.recorded) {
      expect(event).toMatchObject({ kind: "pull", itemName: "Test Play Booster Pack" });
      expect(event.kind === "pull" && event.cards.every((card) => isNotable(card))).toBe(true);
    }
  });

  it("refuses to open the same pack twice", async () => {
    const [pack] = await give("pack");
    await inventory.openItem(jack, pack.id);
    expect(await inventory.openItem(jack, pack.id)).toEqual(err({ kind: "AlreadyOpened" }));
  });

  it("won't open someone else's item", async () => {
    const [pack] = await give("pack");
    expect(await inventory.openItem(actor("mallory"), pack.id)).toEqual(
      err({ kind: "ItemNotFound" }),
    );
    expect(await inventory.openItem(jack, ItemId.of(999))).toEqual(err({ kind: "ItemNotFound" }));
  });

  it("unpacks a bundle one level: packs and a deck to open later, the promo card now", async () => {
    const [bundle] = await give("bundle");
    const result = await inventory.openItem(jack, bundle.id);
    if (!result.ok || result.value.kind !== "product") throw new Error("expected a product");

    expect(result.value.children.map((child) => child.content.kind)).toEqual([
      "pack",
      "pack",
      "deck",
    ]);
    expect(result.value.children.every((child) => child.parentId === bundle.id)).toBe(true);
    expect(result.value.extras).toEqual(["Spindown"]);
    expect(owned("m-1", "foil")).toBe(1);
  });

  it("opens a deck into its deck list's cards", async () => {
    const [bundle] = await give("bundle");
    const unpacked = await inventory.openItem(jack, bundle.id);
    if (!unpacked.ok || unpacked.value.kind !== "product") throw new Error("expected a product");
    const deck = unpacked.value.children[2];

    await inventory.openItem(jack, deck.id);
    expect(owned("l-forest")).toBe(5);
    expect(owned("l-island")).toBe(5);
  });

  it("reports a pack whose recipe has gone, and changes nothing", async () => {
    const [pack] = await give("pack");
    services.boosters = inMemoryBoosterSource([], SAMPLE_FACTS);
    expect(await inventory.openItem(jack, pack.id)).toEqual(err({ kind: "BoosterUnavailable" }));
    expect(collection.log).toEqual([]);
  });
});

describe("openAll", () => {
  it("opens a box and every pack inside it, parents first", async () => {
    const [box] = await give("box");
    const result = await inventory.openAll(jack, [box.id]);
    if (!result.ok) throw new Error("expected openings");

    expect(result.value.map((opening) => opening.kind)).toEqual([
      "product",
      "pack",
      "pack",
      "pack",
    ]);
    expect(items.itemsOf(jack.userId).every((item) => item.status === "opened")).toBe(true);
    const cards = collection.log.flatMap((entry) => entry.gains);
    expect(cards.reduce((sum, gain) => sum + gain.quantity, 0)).toBe(42); // 3 packs × 14
  });

  it("opens several packs at once, each with its own seed", async () => {
    const packs = await give("pack", 3);
    const result = await inventory.openAll(
      jack,
      packs.map((pack) => pack.id),
    );
    if (!result.ok) throw new Error("expected openings");
    const seeds = result.value.map((opening) => (opening.kind === "pack" ? opening.pack.seed : ""));
    expect(new Set(seeds).size).toBe(3);
  });

  it("loads each booster recipe once and batches locks, collection writes, and openings", async () => {
    const baseBoosters = services.boosters;
    const baseItems = services.items;
    const baseCollection = services.collection;
    let configReads = 0;
    let factsReads = 0;
    let lockManyCalls = 0;
    let markOpenedManyCalls = 0;
    let receiveBatchCalls = 0;
    services.boosters = {
      boosterConfig: async (key) => {
        configReads += 1;
        return baseBoosters.boosterConfig(key);
      },
      printingFacts: async (printingIds) => {
        factsReads += 1;
        return baseBoosters.printingFacts(printingIds);
      },
      boosterKeys: () => baseBoosters.boosterKeys(),
    };
    services.items = {
      ...baseItems,
      lockMany: async (itemIds) => {
        lockManyCalls += 1;
        return baseItems.lockMany(itemIds);
      },
      markOpenedMany: async (records) => {
        markOpenedManyCalls += 1;
        return baseItems.markOpenedMany(records);
      },
    };
    services.collection = {
      ...baseCollection,
      receiveBatch: async (userId, batches) => {
        receiveBatchCalls += 1;
        return baseCollection.receiveBatch(userId, batches);
      },
    };

    const packs = await give("pack", 5);
    const result = await inventory.openAll(
      jack,
      packs.map((pack) => pack.id),
    );
    expect(result.ok).toBe(true);
    expect(configReads).toBe(1);
    expect(factsReads).toBe(1);
    expect(lockManyCalls).toBe(1);
    expect(markOpenedManyCalls).toBe(1);
    expect(receiveBatchCalls).toBe(1);
  });
});

describe("nothing inside (found with real data: an empty precon)", () => {
  it("refuses to open a product that gives nothing, and leaves it unopened", async () => {
    services.productCatalog = inMemoryProductCatalog([
      sampleProduct("empty", "Empty Precon", [{ kind: "other", name: "Reference card" }], "deck"),
    ]);
    const [item] = await services.items.add({
      ownerId: jack.userId,
      items: [
        {
          content: { kind: "product", productId: SealedProductId.of("empty") },
          name: "Empty Precon",
          productId: SealedProductId.of("empty"),
        },
      ],
      origin: "purchase",
      parentId: null,
      at: now,
    });
    expect(await inventory.openItem(jack, item.id)).toEqual(err({ kind: "NothingInside" }));
    expect(items.itemsOf(jack.userId)[0].status).toBe("unopened");
  });

  it("refuses to open a deck whose list is empty", async () => {
    services.productCatalog = inMemoryProductCatalog(
      Object.values(SAMPLE_PRODUCTS),
      new Map([["TST/Land Pack", []]]),
    );
    const [bundle] = await give("bundle");
    const unpacked = await inventory.openItem(jack, bundle.id);
    if (!unpacked.ok || unpacked.value.kind !== "product") throw new Error("expected a product");
    expect(await inventory.openItem(jack, unpacked.value.children[2].id)).toEqual(
      err({ kind: "NothingInside" }),
    );
  });
});

describe("reserving and releasing packs for drafts (#91)", () => {
  it("reserves matching packs, blocks normal opening, opens for the reserving draft, and releases cleanly", async () => {
    const packs = await give("pack", 3);
    const ids = packs.map((pack) => pack.id);
    const reserved = await reservePacksForDraft(services, {
      ownerId: jack.userId,
      itemIds: ids,
      setCode: SetCode.of("TST"),
      boosterType: "play",
      reservedRef: "draft:42",
    });
    expect(reserved.ok).toBe(true);
    expect(items.itemsOf(jack.userId).every((item) => item.status === "reserved")).toBe(true);

    // Normal inventory opening rejects reserved items.
    expect(await inventory.openItem(jack, ids[0])).toEqual(err({ kind: "ItemReserved" }));
    // Opening for a different draft ref also rejects.
    expect(
      await openPackForDraft(services, {
        ownerId: jack.userId,
        itemId: ids[0],
        seed: "seed-wrong",
        now,
        reservedRef: "draft:99",
      }),
    ).toEqual(err({ kind: "ItemReserved" }));

    // Opening for the reserving draft succeeds and clears reservedRef.
    const opened = await openPackForDraft(services, {
      ownerId: jack.userId,
      itemId: ids[0],
      seed: "seed-draft",
      now,
      reservedRef: "draft:42",
    });
    expect(opened.ok).toBe(true);
    expect(items.itemsOf(jack.userId)[0]).toMatchObject({ status: "opened", reservedRef: null });

    // Releasing the remaining two returns them to unopened so normal opening works again.
    await releasePacksForDraft(services, { itemIds: ids.slice(1), reservedRef: "draft:42" });
    expect(items.itemsOf(jack.userId)[1]).toMatchObject({ status: "unopened", reservedRef: null });
    expect((await inventory.openItem(jack, ids[1])).ok).toBe(true);
  });

  it("rejects mismatched set/booster, non-packs, and duplicate ids", async () => {
    const [pack] = await give("pack", 1);
    const [box] = await give("box", 1);
    expect(
      await reservePacksForDraft(services, {
        ownerId: jack.userId,
        itemIds: [pack.id],
        setCode: SetCode.of("BLB"),
        boosterType: "play",
        reservedRef: "draft:1",
      }),
    ).toEqual(err({ kind: "PackMismatch" }));
    expect(
      await reservePacksForDraft(services, {
        ownerId: jack.userId,
        itemIds: [box.id],
        setCode: SetCode.of("TST"),
        boosterType: "play",
        reservedRef: "draft:1",
      }),
    ).toEqual(err({ kind: "NotAPack" }));
    expect(
      await reservePacksForDraft(services, {
        ownerId: jack.userId,
        itemIds: [pack.id, pack.id],
        setCode: SetCode.of("TST"),
        boosterType: "play",
        reservedRef: "draft:1",
      }),
    ).toEqual(err({ kind: "ItemNotFound" }));
  });
});
