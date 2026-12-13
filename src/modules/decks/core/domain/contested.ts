import type { Board } from "./boards";
import { isCounted } from "./boards";
import type { OtherDeckUse } from "./deck-view";

// Contested cards across a player's active decks (design doc 81): cards whose combined demand
// across non-archived decks (counted boards only) exceeds the copies the player owns.

/** One active deck's demand for a card. */
export type DeckDemand = Readonly<{
  deckId: number;
  deckName: string;
  quantity: number;
}>;

/** Input for computing whether a card is contested across a player's active decks. */
export type CardDemandInput = Readonly<{
  oracleId: string;
  ownedGame: number;
  ownedReal: number;
  /** Whether real copies count toward owned (defaults to true for player-wide view). */
  usesRealCards?: boolean;
  decks: readonly DeckDemand[];
}>;

/** A card requested by multiple active decks whose combined demand exceeds owned copies. */
export type ContestedCard = Readonly<{
  oracleId: string;
  totalDemand: number;
  owned: number;
  ownedGame: number;
  ownedReal: number;
  shortfall: number;
  deckCount: number;
  decks: readonly DeckDemand[];
}>;

/** Contested status for one deck line in the deck view / builder. */
export type ContestedLineSummary = Readonly<{
  totalDemand: number;
  owned: number;
  deckCount: number;
  otherDecks: readonly OtherDeckUse[];
}>;

/**
 * Pure domain calculation: returns every card requested across 2+ active decks whose combined
 * demand exceeds the player's owned copies (virtual + real when counted). Sorted by shortfall
 * descending, then deck count descending, then oracleId.
 */
export function contestedCopies(inputs: readonly CardDemandInput[]): ContestedCard[] {
  const contested: ContestedCard[] = [];
  for (const input of inputs) {
    const activeDecks = input.decks.filter((deck) => deck.quantity > 0);
    if (activeDecks.length < 2) continue;
    const totalDemand = activeDecks.reduce((total, deck) => total + deck.quantity, 0);
    const owned =
      input.usesRealCards === false ? input.ownedGame : input.ownedGame + input.ownedReal;
    if (totalDemand <= owned) continue;
    contested.push({
      oracleId: input.oracleId,
      totalDemand,
      owned,
      ownedGame: input.ownedGame,
      ownedReal: input.ownedReal,
      shortfall: totalDemand - owned,
      deckCount: activeDecks.length,
      decks: [...activeDecks].sort(
        (first, second) =>
          second.quantity - first.quantity || first.deckName.localeCompare(second.deckName),
      ),
    });
  }
  return contested.sort(
    (first, second) =>
      second.shortfall - first.shortfall ||
      second.deckCount - first.deckCount ||
      first.oracleId.localeCompare(second.oracleId),
  );
}

/**
 * Contested summary for one deck line (or null when uncontested, basic land, or maybeboard).
 * `deckQuantity` may be passed when the same card appears on multiple counted boards in this deck.
 */
export function contestedLineSummary(
  line: Readonly<{
    board: Board;
    quantity: number;
    owned: number;
    isBasicLand: boolean;
    otherDecks: readonly OtherDeckUse[];
  }>,
  deckQuantity?: number,
): ContestedLineSummary | null {
  if (line.isBasicLand || !isCounted(line.board) || line.otherDecks.length === 0) return null;
  const inThisDeck = deckQuantity ?? line.quantity;
  const inOtherDecks = line.otherDecks.reduce((total, use) => total + use.quantity, 0);
  const totalDemand = inThisDeck + inOtherDecks;
  if (totalDemand <= line.owned) return null;
  return {
    totalDemand,
    owned: line.owned,
    deckCount: 1 + line.otherDecks.length,
    otherDecks: line.otherDecks,
  };
}

/** Short label for a contested card badge, e.g. `"Used in 3 decks (own 1)"`. */
export function formatContestedBadge(
  summary: Pick<ContestedLineSummary, "deckCount" | "owned">,
): string {
  return `Used in ${summary.deckCount} decks (own ${summary.owned})`;
}

/** Detailed tooltip listing the competing decks for a contested card. */
export function formatContestedTooltip(summary: ContestedLineSummary): string {
  const others = summary.otherDecks.map((use) => `${use.name} (${use.quantity})`).join(", ");
  return `${formatContestedBadge(summary)} · Also in: ${others}`;
}
