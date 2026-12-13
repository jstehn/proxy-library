import { describe, expect, it } from "vitest";
import {
  buildPhotoAssignments,
  collectSelectablePhotos,
  isPhotoAssignedToProduct,
  otherAssignedProductNames,
  photoChoiceKey,
  type PhotoOfferSummary,
  type ProductPhotoLink,
} from "./photo-assignments";

describe("admin photo assignment helpers", () => {
  const offers: readonly PhotoOfferSummary[] = [
    { name: "Commander Decks", photos: ["img-0", null, "img-2"] },
    { name: "Play Booster", photos: ["pack-0", "pack-1"] },
  ];

  const products: readonly ProductPhotoLink[] = [
    {
      id: "deck-a",
      name: "Squirreled Away",
      wpnName: "Commander Decks",
      photo: "one",
      photoIndex: 0,
    },
    {
      id: "deck-b",
      name: "Animated Army",
      wpnName: "Commander Decks",
      photo: "none",
      photoIndex: null,
    },
    {
      id: "pack-single",
      name: "Play Booster Pack",
      wpnName: "Play Booster",
      photo: "variants",
      photoIndex: null,
    },
  ];

  it("flattens downloaded offer photos and skips undownloaded entries", () => {
    const selectable = collectSelectablePhotos(offers);
    expect(selectable).toEqual([
      {
        choiceKey: "Commander Decks|0",
        offerName: "Commander Decks",
        photoIndex: 0,
        photoCount: 3,
        photoId: "img-0",
      },
      {
        choiceKey: "Commander Decks|2",
        offerName: "Commander Decks",
        photoIndex: 2,
        photoCount: 3,
        photoId: "img-2",
      },
      {
        choiceKey: "Play Booster|0",
        offerName: "Play Booster",
        photoIndex: 0,
        photoCount: 2,
        photoId: "pack-0",
      },
      {
        choiceKey: "Play Booster|1",
        offerName: "Play Booster",
        photoIndex: 1,
        photoCount: 2,
        photoId: "pack-1",
      },
    ]);
  });

  it("tracks single-photo and variant-photo assignments across products", () => {
    const assignments = buildPhotoAssignments(products, offers);

    expect(
      otherAssignedProductNames(assignments, photoChoiceKey("Commander Decks", 0), "deck-a"),
    ).toEqual([]);
    expect(
      otherAssignedProductNames(assignments, photoChoiceKey("Commander Decks", 0), "deck-b"),
    ).toEqual(["Squirreled Away"]);
    expect(
      otherAssignedProductNames(assignments, photoChoiceKey("Commander Decks", 2), "deck-b"),
    ).toEqual([]);
    expect(
      otherAssignedProductNames(assignments, photoChoiceKey("Play Booster", 1), "deck-b"),
    ).toEqual(["Play Booster Pack"]);
  });

  it("identifies whether a photo is assigned to a specific product", () => {
    expect(isPhotoAssignedToProduct(products[0], "Commander Decks", 0)).toBe(true);
    expect(isPhotoAssignedToProduct(products[0], "Commander Decks", 2)).toBe(false);
    expect(isPhotoAssignedToProduct(products[1], "Commander Decks", 0)).toBe(false);
    expect(isPhotoAssignedToProduct(products[2], "Play Booster", 1)).toBe(true);
  });
});
