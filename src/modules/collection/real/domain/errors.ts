import type { Finish } from "@/shared/mtg";

// Every expected failure in the real-collection module (design doc 16, sections 6 and 15).

export type PrintingNotFound = Readonly<{ kind: "PrintingNotFound" }>;
/** Rule 4: that printing was never made in that finish. */
export type FinishNotAvailable = Readonly<{ kind: "FinishNotAvailable"; finishes: Finish[] }>;
/** Rule 3: not a whole number from 0 to 9,999. */
export type QuantityInvalid = Readonly<{ kind: "QuantityInvalid" }>;
/** Design doc 81: binder/box location is longer than the maximum allowed. */
export type LocationInvalid = Readonly<{ kind: "LocationInvalid"; maximum: number }>;
/** The player has no copies in the row they tried to change. */
export type NotOwned = Readonly<{ kind: "NotOwned" }>;
/** A row can only move to another printing of the same card. */
export type NotTheSameCard = Readonly<{ kind: "NotTheSameCard" }>;
/** Moving copies onto a target printing would exceed the maximum quantity per printing. */
export type CapExceeded = Readonly<{ kind: "CapExceeded"; max: number }>;
/** Nothing to import: no lines, or no line that matched a card. */
export type ImportEmpty = Readonly<{ kind: "ImportEmpty" }>;
/** Rule 8: more than 20,000 lines or 5 MB. */
export type ImportTooLarge = Readonly<{
  kind: "ImportTooLarge";
  maxLines: number;
  maxBytes: number;
}>;
/** A CSV file, but not one of the formats we read. */
export type FormatNotRecognized = Readonly<{ kind: "FormatNotRecognized" }>;
/** Rule 6: the collection changed after the preview, so the preview must be made again. */
export type CollectionChanged = Readonly<{ kind: "CollectionChanged" }>;
export type ProductNotFound = Readonly<{ kind: "ProductNotFound" }>;
/** Something the product contains is missing from the catalog. */
export type ProductUnavailable = Readonly<{ kind: "ProductUnavailable" }>;
/**
 * The product holds "one of these" (a variable node) and the player hasn't said which one they
 * got. `index` is which choice this is (in the order they're met), `options` names each one.
 */
export type ChoiceNeeded = Readonly<{ kind: "ChoiceNeeded"; index: number; options: string[] }>;
/** Serial number must be a whole number from 1 to maxSerial (at most 999,999). */
export type SerialInvalid = Readonly<{ kind: "SerialInvalid" }>;
/** That serial number is already recorded for this printing and finish. */
export type DuplicateSerial = Readonly<{ kind: "DuplicateSerial"; serialNumber: number }>;
/** Only printings with the "serialized" promo type can track serial numbers. */
export type NotSerializedPrinting = Readonly<{ kind: "NotSerializedPrinting" }>;
/** The serialized copy does not exist or does not belong to this player. */
export type SerializedCopyNotFound = Readonly<{ kind: "SerializedCopyNotFound" }>;
