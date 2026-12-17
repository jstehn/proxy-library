"use client";
import { useState } from "react";
import type { PrintingCard } from "@/modules/catalog";
import type { DeckLine } from "@/modules/decks";
import { wrapIndex, type CardStepping } from "@/ui/mtg/card-art-logic";

// The card preview of a deck list, stepping forward and back through the lines in the order the
// list shows them. Shared by the builder's list and the read-only shared view.

export type PreviewStepping = Readonly<{
  /** The card being previewed, or null when the preview is closed. */
  card: PrintingCard | null;
  /** The deck line being previewed, or null when the preview is closed. */
  line: DeckLine | null;
  stepping: CardStepping | null;
  open: (line: DeckLine) => void;
  close: () => void;
}>;

export function usePreviewStepping(
  order: readonly DeckLine[],
  cards: Readonly<Record<string, PrintingCard>>,
): PreviewStepping {
  const [index, setIndex] = useState<number | null>(null);
  const line = index !== null ? (order[index] ?? null) : null;
  const card = line !== null ? (cards[line.printingId] ?? null) : null;
  const stepping: CardStepping | null =
    index !== null && order.length > 1
      ? {
          position: index + 1,
          total: order.length,
          onPrevious: () => setIndex((current) => wrapIndex(current ?? 0, -1, order.length)),
          onNext: () => setIndex((current) => wrapIndex(current ?? 0, 1, order.length)),
        }
      : null;

  function open(chosen: DeckLine) {
    const found = order.findIndex((candidate) => candidate.oracleId === chosen.oracleId);
    if (found !== -1) setIndex(found);
  }

  function close() {
    setIndex(null);
  }

  return { card, line, stepping, open, close };
}
