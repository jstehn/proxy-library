import type { SealedProduct, SealedProductId, SetCode } from "@/modules/catalog";
import { err, ok, type Brand, type Result, type UserId } from "@/shared/kernel";
import type { AlreadyOpened, ItemNotFound, ItemNotReserved, ItemReserved } from "./errors";

// Owned sealed things and their lifecycle (design doc 06, sections 3 and 7).

export type ItemId = Brand<number, "ItemId">;
export const ItemId = {
  of(raw: number): ItemId {
    if (!Number.isSafeInteger(raw) || raw <= 0) throw new RangeError(`not an item id: ${raw}`);
    return raw as ItemId;
  },
};

/** What an item is: a product to unpack, a pack to open, or a deck to open. */
export type ItemContent =
  | Readonly<{ kind: "product"; productId: SealedProductId }>
  | Readonly<{ kind: "pack"; setCode: SetCode; boosterType: string }>
  | Readonly<{ kind: "deck"; setCode: SetCode; deckName: string }>;

/** How an item came to be owned. */
export type ItemOrigin = "purchase" | "unpacked";

export type ItemStatus = "unopened" | "reserved" | "opened";

export type Item = Readonly<{
  id: ItemId;
  ownerId: UserId;
  content: ItemContent;
  name: string;
  /** The catalog product it was bought or unpacked as (for its art), if any. */
  productId: SealedProductId | null;
  parentId: ItemId | null;
  status: ItemStatus;
  /** Which draft lobby reserved this item (e.g. `"draft:42"`), or null when not reserved. */
  reservedRef: string | null;
  origin: ItemOrigin;
  acquiredAt: Date;
  openedAt: Date | null;
}>;

/** An item about to be created: everything except what the database assigns. */
export type NewItem = Readonly<{
  content: ItemContent;
  name: string;
  productId: SealedProductId | null;
}>;

/**
 * The item a product becomes. A product that is exactly one pack (every booster pack product)
 * becomes that pack straight away, so buying a pack gives you a pack to open (section 3,
 * "collapsing"). Anything else becomes a product to unpack.
 */
export function itemForProduct(product: SealedProduct): NewItem {
  const [only, ...rest] = product.contents;
  if (only !== undefined && rest.length === 0 && only.kind === "pack") {
    return {
      content: { kind: "pack", setCode: only.setCode, boosterType: only.boosterType },
      name: product.name,
      productId: product.id,
    };
  }
  return {
    content: { kind: "product", productId: product.id },
    name: product.name,
    productId: product.id,
  };
}

/**
 * Transitions an item to `opened` (rule 5). Normal inventory opening requires `unopened`; a draft
 * opening a pack it reserved passes `options.reservedRef` so its own reservation can be consumed.
 * Someone else's item is reported exactly like a missing one, so ids can't be probed.
 */
export function openTransition(
  item: Item | null,
  userId: UserId,
  now: Date,
  options: Readonly<{ reservedRef?: string }> = {},
): Result<Item, ItemNotFound | AlreadyOpened | ItemReserved> {
  if (item === null || item.ownerId !== userId) return err({ kind: "ItemNotFound" });
  if (item.status === "opened") return err({ kind: "AlreadyOpened" });
  if (item.status === "reserved") {
    if (options.reservedRef === undefined || item.reservedRef !== options.reservedRef) {
      return err({ kind: "ItemReserved" });
    }
  }
  return ok({ ...item, status: "opened", reservedRef: null, openedAt: now });
}

/** Reserves an unopened item for a draft lobby (`unopened -> reserved`). */
export function reserveTransition(
  item: Item | null,
  userId: UserId,
  reservedRef: string,
): Result<Item, ItemNotFound | AlreadyOpened | ItemReserved> {
  if (item === null || item.ownerId !== userId) return err({ kind: "ItemNotFound" });
  if (item.status === "opened") return err({ kind: "AlreadyOpened" });
  if (item.status === "reserved") return err({ kind: "ItemReserved" });
  return ok({ ...item, status: "reserved", reservedRef });
}

/** Releases a reserved item back to `unopened` when its reserving lobby closes or the seat leaves. */
export function releaseTransition(
  item: Item | null,
  reservedRef: string,
): Result<Item, ItemNotFound | ItemNotReserved> {
  if (item === null) return err({ kind: "ItemNotFound" });
  if (item.status !== "reserved" || item.reservedRef !== reservedRef) {
    return err({ kind: "ItemNotReserved" });
  }
  return ok({ ...item, status: "unopened", reservedRef: null });
}
