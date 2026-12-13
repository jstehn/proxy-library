import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  PrintingId,
  type SealedContent,
  type SealedProduct,
  SealedProductId,
  SetCode,
} from "@/modules/catalog";
import {
  boosterConfigs,
  cardSets,
  deckLists,
  sealedProducts,
} from "@/modules/catalog/cards/infrastructure/schema";
import type { DbExecutor } from "@/shared/db";
import { UserId, assertNever } from "@/shared/kernel";
import { FinishSchema } from "@/shared/mtg";
import type {
  DeckContents,
  ItemRepository,
  NewItemsInput,
  OpenedItemRecord,
  ProductCatalog,
  StoredOpening,
} from "../application/ports";
import {
  ItemId,
  type Item,
  type ItemContent,
  type ItemOrigin,
  type ItemStatus,
} from "../domain/item";
import { itemOpenings, sealedItems } from "./schema";

type ItemRow = typeof sealedItems.$inferSelect;

const OriginSchema = z.enum(["purchase", "unpacked"]) satisfies z.ZodType<ItemOrigin>;
const StatusSchema = z.enum(["unopened", "reserved", "opened"]) satisfies z.ZodType<ItemStatus>;

/** The columns that describe an item's content, for inserting. */
function contentColumns(content: ItemContent) {
  switch (content.kind) {
    case "product":
      return { contentKind: "product", productId: content.productId };
    case "pack":
      return { contentKind: "pack", setCode: content.setCode, boosterType: content.boosterType };
    case "deck":
      return { contentKind: "deck", setCode: content.setCode, deckName: content.deckName };
    default:
      return assertNever(content);
  }
}

/** A row back to an Item. The CHECK constraints guarantee the columns each kind needs. */
function toItem(row: ItemRow): Item {
  function content(): ItemContent {
    if (row.contentKind === "pack" && row.setCode !== null && row.boosterType !== null) {
      return { kind: "pack", setCode: SetCode.of(row.setCode), boosterType: row.boosterType };
    }
    if (row.contentKind === "deck" && row.setCode !== null && row.deckName !== null) {
      return { kind: "deck", setCode: SetCode.of(row.setCode), deckName: row.deckName };
    }
    if (row.contentKind === "product" && row.productId !== null) {
      return { kind: "product", productId: SealedProductId.of(row.productId) };
    }
    throw new Error(`sealed item ${row.id} has an impossible shape`);
  }

  return {
    id: ItemId.of(row.id),
    ownerId: UserId.of(row.ownerId),
    content: content(),
    name: row.name,
    productId: row.productId === null ? null : SealedProductId.of(row.productId),
    parentId: row.parentId === null ? null : ItemId.of(row.parentId),
    status: StatusSchema.parse(row.status),
    reservedRef: row.reservedRef,
    origin: OriginSchema.parse(row.origin),
    acquiredAt: row.acquiredAt,
    openedAt: row.openedAt,
  };
}

export function drizzleItemRepository(db: DbExecutor): ItemRepository {
  async function add(input: NewItemsInput): Promise<Item[]> {
    if (input.items.length === 0) return [];
    const rows = await db
      .insert(sealedItems)
      .values(
        input.items.map((item) => ({
          ownerId: input.ownerId,
          ...contentColumns(item.content),
          name: item.name,
          productId: item.productId,
          parentId: input.parentId,
          status: "unopened",
          origin: input.origin,
          acquiredAt: input.at,
        })),
      )
      .returning();
    // Postgres returns inserted rows in the order they were given.
    return rows.map(toItem);
  }

  async function lockMany(itemIds: readonly ItemId[]): Promise<Map<ItemId, Item>> {
    if (itemIds.length === 0) return new Map();
    const unique = [...new Set(itemIds)];
    const rows = await db
      .select()
      .from(sealedItems)
      .where(inArray(sealedItems.id, unique))
      .for("update");
    return new Map(rows.map((row) => [ItemId.of(row.id), toItem(row)]));
  }

  async function lock(itemId: ItemId): Promise<Item | null> {
    return (await lockMany([itemId])).get(itemId) ?? null;
  }

  async function markOpenedMany(records: readonly OpenedItemRecord[]): Promise<void> {
    if (records.length === 0) return;
    // Group by openedAt (a single timestamp in `openAll`) so one UPDATE covers the whole batch.
    const byTimestamp = new Map<number, { openedAt: Date | null; ids: ItemId[] }>();
    for (const { item } of records) {
      const key = item.openedAt?.getTime() ?? -1;
      const group = byTimestamp.get(key) ?? { openedAt: item.openedAt, ids: [] };
      group.ids.push(item.id);
      byTimestamp.set(key, group);
    }
    for (const group of byTimestamp.values()) {
      await db
        .update(sealedItems)
        .set({ status: "opened", reservedRef: null, openedAt: group.openedAt })
        .where(inArray(sealedItems.id, group.ids));
    }
    await db.insert(itemOpenings).values(
      records.map(({ item, opening }) => ({
        itemId: item.id,
        seed: opening.kind === "deck" ? null : opening.seed,
        result: opening,
      })),
    );
  }

  async function markOpened(item: Item, opening: StoredOpening): Promise<void> {
    await markOpenedMany([{ item, opening }]);
  }

  async function markReserved(itemIds: readonly ItemId[], reservedRef: string): Promise<void> {
    if (itemIds.length === 0) return;
    await db
      .update(sealedItems)
      .set({ status: "reserved", reservedRef })
      .where(inArray(sealedItems.id, [...itemIds]));
  }

  async function releaseReserved(itemIds: readonly ItemId[], reservedRef: string): Promise<void> {
    if (itemIds.length === 0) return;
    await db
      .update(sealedItems)
      .set({ status: "unopened", reservedRef: null })
      .where(
        and(
          inArray(sealedItems.id, [...itemIds]),
          eq(sealedItems.status, "reserved"),
          eq(sealedItems.reservedRef, reservedRef),
        ),
      );
  }

  async function removeAllOf(ownerId: UserId): Promise<number> {
    // Lock them first: an opening in progress finishes before its item disappears.
    const owned = await db
      .select({ id: sealedItems.id })
      .from(sealedItems)
      .where(eq(sealedItems.ownerId, ownerId))
      .for("update");
    if (owned.length === 0) return 0;
    const ids = owned.map((row) => row.id);
    await db.delete(itemOpenings).where(inArray(itemOpenings.itemId, ids));
    // One statement, so a box and the packs inside it (parent_id) go together.
    await db.delete(sealedItems).where(inArray(sealedItems.id, ids));
    return ids.length;
  }

  return {
    add,
    lock,
    lockMany,
    markOpened,
    markOpenedMany,
    markReserved,
    releaseReserved,
    removeAllOf,
  };
}

// Stored catalog JSON, checked again on the way in ("parse, don't validate").

/** A product's contents: a tree, so the schema refers to itself (z.lazy delays the lookup). */
const SealedContentSchema: z.ZodType<SealedContent> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("pack"),
      setCode: z.string().transform(SetCode.of),
      boosterType: z.string(),
    }),
    z.object({
      kind: z.literal("sealed"),
      productId: z.string().transform(SealedProductId.of),
      count: z.number().int().positive(),
    }),
    z.object({
      kind: z.literal("card"),
      printingId: z.string().transform(PrintingId.of),
      finish: FinishSchema,
    }),
    z.object({
      kind: z.literal("deck"),
      setCode: z.string().transform(SetCode.of),
      deckName: z.string(),
    }),
    z.object({ kind: z.literal("other"), name: z.string() }),
    z.object({ kind: z.literal("variable"), options: z.array(z.array(SealedContentSchema)) }),
  ]),
);

const DeckCardsSchema = z.array(
  z.object({
    printingId: z.string().transform(PrintingId.of),
    count: z.number().int().positive(),
    finish: FinishSchema,
    board: z.enum(["commander", "main", "side"]),
  }),
);

export function drizzleProductCatalog(db: DbExecutor): ProductCatalog {
  async function products(
    productIds: readonly SealedProductId[],
  ): Promise<Map<SealedProductId, SealedProduct>> {
    if (productIds.length === 0) return new Map();
    const rows = await db
      .select()
      .from(sealedProducts)
      .where(inArray(sealedProducts.id, [...new Set(productIds)]));
    return new Map(
      rows.map((row) => {
        const id = SealedProductId.of(row.id);
        const product: SealedProduct = {
          id,
          setCode: SetCode.of(row.setCode),
          name: row.name,
          category: row.category,
          subtype: row.subtype,
          releaseDate: row.releaseDate,
          contents: z.array(SealedContentSchema).parse(row.contents),
        };
        return [id, product];
      }),
    );
  }

  async function deckCards(setCode: SetCode, deckName: string): Promise<DeckContents | null> {
    const [row] = await db
      .select({ type: deckLists.type, cards: deckLists.cards })
      .from(deckLists)
      .where(and(eq(deckLists.setCode, setCode), eq(deckLists.name, deckName)));
    if (row === undefined) return null;
    return {
      type: row.type,
      cards: DeckCardsSchema.parse(row.cards).map((card) => ({
        printingId: card.printingId,
        finish: card.finish,
        quantity: card.count,
        board: card.board,
      })),
    };
  }

  return { products, deckCards };
}

/** Everything `pnpm worker check-products` needs, read once (design doc 11, section 5). */
export async function loadProductCheck(db: DbExecutor) {
  const [productRows, boosterRows, deckRows] = await Promise.all([
    db
      .select({
        id: sealedProducts.id,
        setCode: sealedProducts.setCode,
        name: sealedProducts.name,
        category: sealedProducts.category,
        subtype: sealedProducts.subtype,
        releaseDate: sealedProducts.releaseDate,
        contents: sealedProducts.contents,
        isEnabled: cardSets.isEnabled,
        isListed: sealedProducts.isListed,
      })
      .from(sealedProducts)
      .innerJoin(cardSets, eq(cardSets.code, sealedProducts.setCode)),
    db
      .select({ setCode: boosterConfigs.setCode, boosterType: boosterConfigs.boosterType })
      .from(boosterConfigs),
    db
      .select({ setCode: deckLists.setCode, name: deckLists.name, cards: deckLists.cards })
      .from(deckLists),
  ]);
  const products = new Map<SealedProductId, SealedProduct & { isForSale: boolean }>();
  for (const row of productRows) {
    const id = SealedProductId.of(row.id);
    products.set(id, {
      id,
      setCode: SetCode.of(row.setCode),
      name: row.name,
      category: row.category,
      subtype: row.subtype,
      releaseDate: row.releaseDate,
      contents: z.array(SealedContentSchema).parse(row.contents),
      isForSale: row.isEnabled && row.isListed,
    });
  }
  const boosters = new Set(boosterRows.map((row) => `${row.setCode}/${row.boosterType}`));
  const deckSizes = new Map(
    deckRows.map((row) => [
      `${row.setCode}/${row.name}`,
      Array.isArray(row.cards) ? row.cards.length : 0,
    ]),
  );
  return {
    /** Listed products in enabled sets: the ones players can see. */
    toCheck: [...products.values()].filter((product) => product.isForSale),
    knowledge: {
      product: (id: SealedProductId) => products.get(id) ?? null,
      hasBooster: (setCode: string, boosterType: string) =>
        boosters.has(`${setCode}/${boosterType}`),
      deckSize: (setCode: string, deckName: string) =>
        deckSizes.get(`${setCode}/${deckName}`) ?? null,
    },
  };
}
