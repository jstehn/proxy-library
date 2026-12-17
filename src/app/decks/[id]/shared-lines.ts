import type { DeckLine } from "@/modules/decks";

/**
 * Strips owner-private collection fields (`otherDecks` and collection counts) before a
 * shared or public deck's lines cross the `"use client"` boundary into the RSC payload.
 * Deck-level card notes, roles, and tags are preserved (matching the public Deck Guide).
 */
export function sanitizeSharedLines(lines: readonly DeckLine[]): DeckLine[] {
  return lines.map((line) => ({
    ...line,
    owned: 0,
    ownedReal: 0,
    free: 0,
    otherDecks: [],
  }));
}
