export type PhotoOfferSummary = Readonly<{
  name: string;
  photos: ReadonlyArray<string | null>;
}>;

export type ProductPhotoLink = Readonly<{
  id: string;
  name: string;
  wpnName: string | null;
  photo: "variants" | "one" | "none" | null;
  photoIndex: number | null;
}>;

export type SelectableOfferPhoto = Readonly<{
  choiceKey: string;
  offerName: string;
  photoIndex: number;
  photoCount: number;
  photoId: string;
}>;

export type AssignedProduct = Readonly<{
  productId: string;
  productName: string;
}>;

/** Encode a WPN offer name and 0-based photo index into the form value `choosePhotoAction` expects. */
export function photoChoiceKey(offerName: string, photoIndex: number): string {
  return `${offerName}|${photoIndex}`;
}

/** Flatten downloaded WPN offer photos into clickable thumbnail entries, preserving offer order. */
export function collectSelectablePhotos(
  offers: readonly PhotoOfferSummary[],
): SelectableOfferPhoto[] {
  const selectable: SelectableOfferPhoto[] = [];
  for (const offer of offers) {
    offer.photos.forEach((photoId, photoIndex) => {
      if (photoId !== null) {
        selectable.push({
          choiceKey: photoChoiceKey(offer.name, photoIndex),
          offerName: offer.name,
          photoIndex,
          photoCount: offer.photos.length,
          photoId,
        });
      }
    });
  }
  return selectable;
}

/** Map each WPN photo choice key to the products in this set currently using that photo. */
export function buildPhotoAssignments(
  products: readonly ProductPhotoLink[],
  offers: readonly PhotoOfferSummary[],
): Map<string, readonly AssignedProduct[]> {
  const offerPhotoCounts = new Map<string, number>();
  for (const offer of offers) {
    offerPhotoCounts.set(offer.name, offer.photos.length);
  }

  const assignments = new Map<string, AssignedProduct[]>();
  const record = (choiceKey: string, product: ProductPhotoLink) => {
    const existing = assignments.get(choiceKey) ?? [];
    existing.push({ productId: product.id, productName: product.name });
    assignments.set(choiceKey, existing);
  };

  for (const product of products) {
    if (product.wpnName === null) continue;
    if (product.photo === "one" && product.photoIndex !== null) {
      record(photoChoiceKey(product.wpnName, product.photoIndex), product);
    } else if (product.photo === "variants") {
      const count = offerPhotoCounts.get(product.wpnName) ?? 0;
      for (let index = 0; index < count; index += 1) {
        record(photoChoiceKey(product.wpnName, index), product);
      }
    }
  }

  return assignments;
}

/** Whether a specific WPN offer photo is currently active for `product`. */
export function isPhotoAssignedToProduct(
  product: ProductPhotoLink,
  offerName: string,
  photoIndex: number,
): boolean {
  if (product.wpnName !== offerName) return false;
  if (product.photo === "variants") return true;
  return product.photo === "one" && product.photoIndex === photoIndex;
}

/** Names of other products in the same set that already use the photo identified by `choiceKey`. */
export function otherAssignedProductNames(
  assignments: ReadonlyMap<string, readonly AssignedProduct[]>,
  choiceKey: string,
  currentProductId: string,
): string[] {
  const assigned = assignments.get(choiceKey);
  if (assigned === undefined) return [];
  return assigned
    .filter((entry) => entry.productId !== currentProductId)
    .map((entry) => entry.productName);
}
