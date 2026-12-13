import { describe, expect, it } from "vitest";
import type { PrintingCard } from "@/modules/catalog";
import type { ProductForSale } from "@/modules/store";
import { Cents } from "@/shared/kernel";
import {
  buildCommanderPreviewItems,
  collectCommanderPrintingIds,
  resolvePreconCommanders,
} from "./precon-preview-helpers";

function samplePrinting(id: string, name: string): PrintingCard {
  return {
    id,
    name,
    setCode: "BLC",
    collectorNumber: id,
    rarity: "mythic",
    variantLabel: "",
    artist: "Artist",
    hasImage: true,
    hasBackImage: false,
    promoTypes: [],
    finishes: ["nonfoil"],
    layout: "normal",
    colors: [],
    producedMana: [],
    prices: {},
    faces: [],
  };
}

function sampleProduct(overrides: Partial<ProductForSale> = {}): ProductForSale {
  return {
    id: "prod-1",
    name: "Squirreled Away",
    category: "deck",
    subtype: "commander",
    msrp: Cents.of(4500),
    listPrice: Cents.of(4500),
    photoIds: [],
    featured: { printingId: "face-1", artist: "Artist" },
    altCommanderPrintingIds: ["alt-1", "alt-2"],
    description: null,
    contents: [],
    releaseDate: null,
    ...overrides,
  };
}

describe("precon preview helpers", () => {
  it("collects unique face and alt commander printing ids across products", () => {
    const products: readonly ProductForSale[] = [
      sampleProduct({
        id: "deck-1",
        featured: { printingId: "face-1", artist: null },
        altCommanderPrintingIds: ["alt-1", "alt-2"],
      }),
      sampleProduct({
        id: "deck-2",
        featured: { printingId: "face-2", artist: null },
        altCommanderPrintingIds: ["alt-2", "alt-3"],
      }),
      sampleProduct({
        id: "pack-1",
        featured: null,
        altCommanderPrintingIds: [],
      }),
    ];

    expect(collectCommanderPrintingIds(products)).toEqual([
      "face-1",
      "alt-1",
      "alt-2",
      "face-2",
      "alt-3",
    ]);
  });

  it("resolves face and alt commanders while skipping missing printings", () => {
    const face = samplePrinting("face-1", "Hazel of the Rootbloom");
    const alt = samplePrinting("alt-1", "Chatterfang, Squirrel General");
    const commanders = new Map<string, PrintingCard>([
      [face.id, face],
      [alt.id, alt],
    ]);

    const resolved = resolvePreconCommanders(
      sampleProduct({ altCommanderPrintingIds: ["alt-1", "missing-alt"] }),
      commanders,
    );

    expect(resolved.faceCommander).toBe(face);
    expect(resolved.altCommanders).toEqual([alt]);
  });

  it("builds deduplicated CardPreviewGroup items with face commanders before alt commanders", () => {
    const face = samplePrinting("face-1", "Hazel of the Rootbloom");
    const alt = samplePrinting("alt-1", "Chatterfang, Squirrel General");
    const commanders = new Map<string, PrintingCard>([
      [face.id, face],
      [alt.id, alt],
    ]);
    const products: readonly ProductForSale[] = [
      sampleProduct({ id: "deck-1", altCommanderPrintingIds: ["alt-1"] }),
      sampleProduct({ id: "deck-2", featured: null, altCommanderPrintingIds: ["alt-1"] }),
    ];

    const items = buildCommanderPreviewItems(products, commanders);
    expect(items.map((item) => item.printing.id)).toEqual(["face-1", "alt-1"]);
  });
});
