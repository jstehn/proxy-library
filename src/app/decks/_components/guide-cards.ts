import type { PrintingCard } from "@/modules/catalog";
import type { DeckLine } from "@/modules/decks";
import type { GuideCardPreviewItem } from "./deck-guide-primer";

/** Builds a lowercase-card-name → preview item map for interactive Deck Guide previews. */
export function buildGuideCardsByName(
  lines: readonly DeckLine[],
  cards: ReadonlyMap<string, PrintingCard> | Readonly<Record<string, PrintingCard>>,
): Record<string, GuideCardPreviewItem> {
  const byName: Record<string, GuideCardPreviewItem> = {};
  const lookup = (printingId: string): PrintingCard | undefined =>
    cards instanceof Map
      ? cards.get(printingId)
      : (cards as Record<string, PrintingCard>)[printingId];

  for (const line of lines) {
    const key = line.name.toLowerCase();
    if (byName[key] !== undefined) continue;
    const printing = lookup(line.printingId);
    if (printing === undefined) continue;
    byName[key] = {
      printing,
      deckContext: {
        note: line.note,
        role: line.role,
        tags: line.tags,
      },
    };
  }
  return byName;
}
