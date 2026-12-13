import type { SetCode } from "@/modules/catalog";
import { openBooster, type Pack, type PacksServices } from "@/modules/packs";
import { err, ok, type Result, type UserId } from "@/shared/kernel";
import type {
  AlreadyOpened,
  BoosterUnavailable,
  ItemNotFound,
  ItemReserved,
  NotAPack,
  PackMismatch,
} from "../domain/errors";
import {
  openTransition,
  releaseTransition,
  reserveTransition,
  type Item,
  type ItemId,
} from "../domain/item";
import type { InventoryServices } from "./ports";

/**
 * Opens one of a player's unopened (or draft-reserved) booster packs into a draft, inside the
 * caller's transaction. The item is marked opened with what it held, like any opening, but the
 * cards go to the draft, not to the player's collection.
 */
export async function openPackForDraft(
  services: Pick<InventoryServices, "items"> & PacksServices,
  input: Readonly<{
    ownerId: UserId;
    itemId: ItemId;
    seed: string;
    now: Date;
    reservedRef?: string;
  }>,
): Promise<
  Result<Pack, ItemNotFound | AlreadyOpened | ItemReserved | NotAPack | BoosterUnavailable>
> {
  const locked = await services.items.lock(input.itemId);
  const transition = openTransition(locked, input.ownerId, input.now, {
    reservedRef: input.reservedRef,
  });
  if (!transition.ok) return transition;
  const item = transition.value;
  if (item.content.kind !== "pack") return err({ kind: "NotAPack" });
  const opened = await openBooster(services, {
    setCode: item.content.setCode,
    boosterType: item.content.boosterType,
    seed: input.seed,
  });
  if (!opened.ok) return opened;
  await services.items.markOpened(item, {
    kind: "pack",
    seed: input.seed,
    variantIndex: opened.value.variantIndex,
    cards: opened.value.cards,
  });
  return ok(opened.value);
}

export type ReservePacksError =
  ItemNotFound | AlreadyOpened | ItemReserved | NotAPack | PackMismatch;

/**
 * Reserves a player's unopened booster packs for a draft lobby (bring-your-own-packs), inside the
 * caller's transaction. Every id must be unique, owned by `ownerId`, unopened, and match the
 * draft's `setCode` and `boosterType`.
 */
export async function reservePacksForDraft(
  services: Pick<InventoryServices, "items">,
  input: Readonly<{
    ownerId: UserId;
    itemIds: readonly ItemId[];
    setCode: SetCode;
    boosterType: string;
    reservedRef: string;
  }>,
): Promise<Result<Item[], ReservePacksError>> {
  const uniqueIds = [...new Set(input.itemIds)];
  if (uniqueIds.length !== input.itemIds.length) return err({ kind: "ItemNotFound" });
  const locked = await services.items.lockMany(uniqueIds);
  const reserved: Item[] = [];
  for (const itemId of input.itemIds) {
    const item = locked.get(itemId) ?? null;
    const transition = reserveTransition(item, input.ownerId, input.reservedRef);
    if (!transition.ok) return transition;
    if (transition.value.content.kind !== "pack") return err({ kind: "NotAPack" });
    if (
      transition.value.content.setCode !== input.setCode ||
      transition.value.content.boosterType !== input.boosterType
    ) {
      return err({ kind: "PackMismatch" });
    }
    reserved.push(transition.value);
  }
  await services.items.markReserved(input.itemIds, input.reservedRef);
  return ok(reserved);
}

/** Releases packs reserved for a draft lobby back to `unopened`, inside the caller's transaction. */
export async function releasePacksForDraft(
  services: Pick<InventoryServices, "items">,
  input: Readonly<{ itemIds: readonly ItemId[]; reservedRef: string }>,
): Promise<void> {
  if (input.itemIds.length === 0) return;
  const locked = await services.items.lockMany(input.itemIds);
  const releasable: ItemId[] = [];
  for (const itemId of input.itemIds) {
    const released = releaseTransition(locked.get(itemId) ?? null, input.reservedRef);
    if (released.ok) releasable.push(released.value.id);
  }
  if (releasable.length > 0) {
    await services.items.releaseReserved(releasable, input.reservedRef);
  }
}
