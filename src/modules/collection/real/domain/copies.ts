import type { PrintingId } from "@/modules/catalog";
import type { Finish } from "@/shared/mtg";

// The real collection's vocabulary (design doc 16, section 4; ADR 0011: printing × finish).

/** Rule 3: at most this many copies of one printing in one finish. */
export const MAX_REAL_QUANTITY = 9999;

/** Design doc 81: maximum trimmed character length for a physical binder/box location. */
export const MAX_REAL_LOCATION_LENGTH = 100;

/** Which row of the real collection: a printing in a finish. */
export type RealCopyKey = Readonly<{ printingId: PrintingId; finish: Finish }>;

/** One row of the real collection: some copies of a printing in a finish. */
export type RealCopy = RealCopyKey &
  Readonly<{
    quantity: number;
    /** Optional physical storage location (undefined = preserve on update, null = unset). */
    location?: string | null;
  }>;

/** "printing/finish": a key for maps of copies. */
export function copyKey(key: RealCopyKey): string {
  return `${key.printingId}/${key.finish}`;
}

/** Rule 3: a whole number from 0 (delete the row) to the maximum. */
export function isValidQuantity(quantity: number): boolean {
  return Number.isSafeInteger(quantity) && quantity >= 0 && quantity <= MAX_REAL_QUANTITY;
}

/** Trims a physical location; empty or whitespace-only becomes null. */
export function normalizeLocation(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  return trimmed === "" ? null : trimmed;
}

/** Whether a physical location fits within the 100-character limit (null/empty is valid). */
export function isValidLocation(raw: string | null | undefined): boolean {
  const normalized = normalizeLocation(raw);
  return normalized === null || normalized.length <= MAX_REAL_LOCATION_LENGTH;
}

/**
 * Adds up copies of the same printing and finish (a list may name a card twice), keeping
 * first-seen order and never going over the maximum. Keeps the first non-null location.
 */
export function sumCopies(copies: readonly RealCopy[]): RealCopy[] {
  const totals = new Map<string, RealCopy>();
  for (const copy of copies) {
    const key = copyKey(copy);
    const existing = totals.get(key);
    const quantity = Math.min(MAX_REAL_QUANTITY, (existing?.quantity ?? 0) + copy.quantity);
    const location = existing?.location ?? copy.location;
    totals.set(key, {
      printingId: copy.printingId,
      finish: copy.finish,
      quantity,
      ...(location !== undefined ? { location } : {}),
    });
  }
  return [...totals.values()].filter((copy) => copy.quantity > 0);
}
