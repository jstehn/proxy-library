import type { CardPreviewItem } from "@/app/_components/card-preview-group";
import type { PrintingCard } from "@/modules/catalog";
import type { ProductForSale } from "@/modules/store";

export type ResolvedPreconCommanders = Readonly<{
  faceCommander: PrintingCard | undefined;
  altCommanders: readonly PrintingCard[];
}>;

/** Collect all unique commander and alt-commander printing ids needed to render a product list. */
export function collectCommanderPrintingIds(products: readonly ProductForSale[]): string[] {
  const seen = new Set<string>();
  const printingIds: string[] = [];
  for (const product of products) {
    if (product.featured !== null && !seen.has(product.featured.printingId)) {
      seen.add(product.featured.printingId);
      printingIds.push(product.featured.printingId);
    }
    for (const altPrintingId of product.altCommanderPrintingIds) {
      if (!seen.has(altPrintingId)) {
        seen.add(altPrintingId);
        printingIds.push(altPrintingId);
      }
    }
  }
  return printingIds;
}

/** Resolve a product's face commander and any eligible alternate commanders from loaded printings. */
export function resolvePreconCommanders(
  product: ProductForSale,
  commanders: ReadonlyMap<string, PrintingCard>,
): ResolvedPreconCommanders {
  const faceCommander =
    product.featured !== null ? commanders.get(product.featured.printingId) : undefined;
  const altCommanders: PrintingCard[] = [];
  for (const altPrintingId of product.altCommanderPrintingIds) {
    const printing = commanders.get(altPrintingId);
    if (printing !== undefined) {
      altCommanders.push(printing);
    }
  }
  return { faceCommander, altCommanders };
}

/** Build the ordered, deduplicated card preview items for a store section's CardPreviewGroup. */
export function buildCommanderPreviewItems(
  products: readonly ProductForSale[],
  commanders: ReadonlyMap<string, PrintingCard>,
): CardPreviewItem[] {
  const seen = new Set<string>();
  const items: CardPreviewItem[] = [];
  for (const product of products) {
    const { faceCommander, altCommanders } = resolvePreconCommanders(product, commanders);
    if (faceCommander !== undefined && !seen.has(faceCommander.id)) {
      seen.add(faceCommander.id);
      items.push({ printing: faceCommander });
    }
    for (const altCommander of altCommanders) {
      if (!seen.has(altCommander.id)) {
        seen.add(altCommander.id);
        items.push({ printing: altCommander });
      }
    }
  }
  return items;
}
