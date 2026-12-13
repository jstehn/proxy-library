import type { Actor } from "@/modules/accounts";
import type { PrintingId } from "@/modules/catalog";
import { err, ok, type Result } from "@/shared/kernel";
import type { Finish } from "@/shared/mtg";
import {
  isValidLocation,
  MAX_REAL_LOCATION_LENGTH,
  MAX_REAL_QUANTITY,
  normalizeLocation,
} from "../domain/copies";
import type {
  CapExceeded,
  DuplicateSerial,
  FinishNotAvailable,
  LocationInvalid,
  NotSerializedPrinting,
  PrintingNotFound,
  SerialInvalid,
  SerializedCopyNotFound,
} from "../domain/errors";
import { isValidSerial } from "../domain/serialized";
import type { RealCollectionDependencies, SerializedCopy } from "./ports";

// Individual serialized card copies (ADR 0011 option b, Task #68). Every mutation keeps
// `real_cards.quantity` synced to the count of `real_serialized_copies` rows for that
// `(userId, printingId, finish)` inside the same `realCollection.lock(userId)` transaction.

export type AddSerializedCopyInput = Readonly<{
  printingId: PrintingId;
  finish: Finish;
  serialNumber: number;
  maxSerial: number;
  location?: string | null;
}>;

export type AddSerializedCopyError =
  | SerialInvalid
  | LocationInvalid
  | PrintingNotFound
  | FinishNotAvailable
  | NotSerializedPrinting
  | DuplicateSerial
  | CapExceeded;

export type RemoveSerializedCopyInput = Readonly<{ copyId: number }>;

export type SetSerializedCopyLocationInput = Readonly<{
  copyId: number;
  location: string | null;
}>;

export type SetSerializedCopyLocationError = SerializedCopyNotFound | LocationInvalid;

export function makeManageSerialized(dependencies: RealCollectionDependencies) {
  const { unitOfWork, clock } = dependencies;

  /**
   * Records a serialized copy (e.g. #127/500) and syncs `real_cards.quantity` to the total
   * number of serialized copies owned for that printing and finish.
   */
  async function addSerializedCopy(
    actor: Actor,
    input: AddSerializedCopyInput,
  ): Promise<Result<SerializedCopy, AddSerializedCopyError>> {
    if (!isValidSerial(input.serialNumber, input.maxSerial)) {
      return err({ kind: "SerialInvalid" });
    }
    if (input.location !== undefined && !isValidLocation(input.location)) {
      return err({ kind: "LocationInvalid", maximum: MAX_REAL_LOCATION_LENGTH });
    }
    const normalizedLocation = normalizeLocation(input.location);

    return unitOfWork.run<SerializedCopy, AddSerializedCopyError>(
      async ({ realCollection, printingMatcher }) => {
        const facts = (await printingMatcher.facts([input.printingId])).get(input.printingId);
        if (facts === undefined) return err({ kind: "PrintingNotFound" });
        if (!facts.isSerialized) return err({ kind: "NotSerializedPrinting" });
        if (!facts.finishes.includes(input.finish)) {
          return err({ kind: "FinishNotAvailable", finishes: [...facts.finishes] });
        }

        await realCollection.lock(actor.userId);
        const key = { printingId: input.printingId, finish: input.finish };
        const existing = await realCollection.serializedCopies(actor.userId, key);
        if (existing.some((copy) => copy.serialNumber === input.serialNumber)) {
          return err({ kind: "DuplicateSerial", serialNumber: input.serialNumber });
        }
        const nextQuantity = existing.length + 1;
        if (nextQuantity > MAX_REAL_QUANTITY) {
          return err({ kind: "CapExceeded", max: MAX_REAL_QUANTITY });
        }

        const now = clock.now();
        const created = await realCollection.addSerializedCopy({
          userId: actor.userId,
          printingId: input.printingId,
          finish: input.finish,
          serialNumber: input.serialNumber,
          maxSerial: input.maxSerial,
          location: normalizedLocation,
          addedAt: now,
        });
        await realCollection.set(
          actor.userId,
          { printingId: input.printingId, finish: input.finish, quantity: nextQuantity },
          now,
        );
        return ok(created);
      },
    );
  }

  /**
   * Removes an owned serialized copy and syncs `real_cards.quantity` to the remaining count
   * (deleting the `real_cards` row when the last serialized copy is removed).
   */
  async function removeSerializedCopy(
    actor: Actor,
    input: RemoveSerializedCopyInput,
  ): Promise<Result<SerializedCopy, SerializedCopyNotFound>> {
    return unitOfWork.run<SerializedCopy, SerializedCopyNotFound>(async ({ realCollection }) => {
      await realCollection.lock(actor.userId);
      const existing = await realCollection.findSerializedCopy(input.copyId, actor.userId);
      if (existing === null) return err({ kind: "SerializedCopyNotFound" });

      await realCollection.removeSerializedCopy(existing.id);
      const remaining = await realCollection.serializedCopies(actor.userId, {
        printingId: existing.printingId,
        finish: existing.finish,
      });
      await realCollection.set(
        actor.userId,
        {
          printingId: existing.printingId,
          finish: existing.finish,
          quantity: remaining.length,
        },
        clock.now(),
      );
      return ok(existing);
    });
  }

  /** Updates or clears the physical storage location of a serialized copy. */
  async function setSerializedCopyLocation(
    actor: Actor,
    input: SetSerializedCopyLocationInput,
  ): Promise<Result<SerializedCopy, SetSerializedCopyLocationError>> {
    if (!isValidLocation(input.location)) {
      return err({ kind: "LocationInvalid", maximum: MAX_REAL_LOCATION_LENGTH });
    }
    const normalizedLocation = normalizeLocation(input.location);
    return unitOfWork.run<SerializedCopy, SetSerializedCopyLocationError>(
      async ({ realCollection }) => {
        await realCollection.lock(actor.userId);
        const existing = await realCollection.findSerializedCopy(input.copyId, actor.userId);
        if (existing === null) return err({ kind: "SerializedCopyNotFound" });

        await realCollection.setSerializedCopyLocation(existing.id, normalizedLocation);
        const updated: SerializedCopy = { ...existing, location: normalizedLocation };
        return ok(updated);
      },
    );
  }

  return { addSerializedCopy, removeSerializedCopy, setSerializedCopyLocation };
}
