import type { DeckLine } from "@/modules/decks";

/**
 * Strips owner-private fields (`otherDecks`, collection counts, and private notes) before a
 * shared or public deck's lines cross the `"use client"` boundary into the RSC payload.
 */
export function sanitizeSharedLines(lines: readonly DeckLine[]): DeckLine[] {
  return lines.map((line) => ({
    ...line,
    owned: 0,
    ownedReal: 0,
    free: 0,
    otherDecks: [],
    note: null,
  }));
}
