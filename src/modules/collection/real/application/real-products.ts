import type { Actor } from "@/modules/accounts";
import type { PrintingId, SealedProduct, SealedProductId } from "@/modules/catalog";
import { err, ok, type Result } from "@/shared/kernel";
import {
  isValidLocation,
  isValidQuantity,
  MAX_REAL_LOCATION_LENGTH,
  normalizeLocation,
  sumCopies,
  type RealCopy,
} from "../domain/copies";
import type {
  ChoiceNeeded,
  FinishNotAvailable,
  ImportEmpty,
  ImportTooLarge,
  LocationInvalid,
  NotOwned,
  PrintingNotFound,
  ProductNotFound,
  ProductUnavailable,
  QuantityInvalid,
} from "../domain/errors";
import { planImport, planRemoval, type ImportPlan } from "../domain/import-plan";
import {
  contentReferences,
  realProductCards,
  type ProductCards,
  type ProductDeckList,
  type VariableChoices,
} from "../domain/product-cards";
import { MAX_IMPORT_BYTES, MAX_IMPORT_LINES } from "./import";
import type { ProductContents, RealCollectionDependencies } from "./ports";

// Products owned for real (design doc 16, section 15): recording one adds its known cards.

export type AddRealProductInput = Readonly<{
  productId: SealedProductId;
  choices: VariableChoices;
}>;

/** What recording a product did: its record, its cards and decks, and what wasn't added. */
export type AddedRealProduct = Readonly<{
  realProductId: number;
  product: SealedProduct;
  cards: ProductCards;
  plan: ImportPlan;
}>;

export type AddRealProductError = ProductNotFound | ProductUnavailable | ChoiceNeeded;

export type RemoveRealProductInput = Readonly<{ realProductId: number; removeCards: boolean }>;

export type RecordRealProductPullsInput = Readonly<{
  realProductId: number;
  copies: readonly RealCopy[];
}>;

export type RecordRealProductPullsError =
  | NotOwned
  | ImportEmpty
  | ImportTooLarge
  | PrintingNotFound
  | FinishNotAvailable
  | QuantityInvalid
  | LocationInvalid;

/** Nested products can be several levels deep, but never this deep (a loop in bad data). */
const MAX_DEPTH = 8;

/**
 * Reads everything a product refers to (nested products level by level, then precon lists) and
 * works out its known cards. Null when the product itself doesn't exist.
 */
async function loadProductCards(
  productContents: ProductContents,
  productId: SealedProductId,
  choices: VariableChoices,
): Promise<{
  product: SealedProduct;
  cards: Result<ProductCards, ProductUnavailable | ChoiceNeeded>;
} | null> {
  const products = await productContents.products([productId]);
  const product = products.get(productId);
  if (product === undefined) return null;

  const deckLists = new Map<string, ProductDeckList | null>();
  let level: readonly SealedProduct[] = [product];
  for (let depth = 0; depth < MAX_DEPTH && level.length > 0; depth++) {
    const references = level.map((each) => contentReferences(each.contents));
    for (const deck of references.flatMap((each) => each.decks)) {
      const key = `${deck.setCode}/${deck.deckName}`;
      if (!deckLists.has(key)) {
        deckLists.set(key, await productContents.deckCards(deck.setCode, deck.deckName));
      }
    }
    const newIds = references.flatMap((each) => each.productIds).filter((id) => !products.has(id));
    const found = await productContents.products([...new Set(newIds)]);
    found.forEach((nested, id) => products.set(id, nested));
    level = [...found.values()];
  }

  const cards = realProductCards(
    product.contents,
    (id) => products.get(id) ?? null,
    (setCode, deckName) => deckLists.get(`${setCode}/${deckName}`) ?? null,
    choices,
  );
  return { product, cards };
}

export function makeRealProducts(dependencies: RealCollectionDependencies) {
  const { unitOfWork, clock } = dependencies;

  /**
   * Records a product owned for real and adds its known cards to the real collection, in one
   * transaction (rule 10). Making decks from its precons is the caller's next step (rule 11).
   */
  async function addRealProduct(
    actor: Actor,
    input: AddRealProductInput,
  ): Promise<Result<AddedRealProduct, AddRealProductError>> {
    return unitOfWork.run<AddedRealProduct, AddRealProductError>(
      async ({ realCollection, productContents }) => {
        const loaded = await loadProductCards(productContents, input.productId, input.choices);
        if (loaded === null) return err({ kind: "ProductNotFound" });
        if (!loaded.cards.ok) return loaded.cards;

        await realCollection.lock(actor.userId);
        const now = clock.now();
        const current = await realCollection.copies(actor.userId);
        const plan = planImport(current, loaded.cards.value.copies, "add");
        await realCollection.apply(actor.userId, plan, now);
        const realProductId = await realCollection.addProduct(
          actor.userId,
          input.productId,
          input.choices,
          now,
        );
        const added: AddedRealProduct = {
          realProductId,
          product: loaded.product,
          cards: loaded.cards.value,
          plan,
        };
        return ok(added);
      },
    );
  }

  /**
   * Records cards pulled from boosters inside a real product (Task #90): verifies ownership,
   * adds the copies to `real_cards` via `planImport(..., "add")`, and records the pulls so
   * removing the product later with "Also remove its cards" backs them out cleanly too.
   */
  async function recordRealProductPulls(
    actor: Actor,
    input: RecordRealProductPullsInput,
  ): Promise<Result<ImportPlan, RecordRealProductPullsError>> {
    if (input.copies.length === 0) return err({ kind: "ImportEmpty" });
    if (input.copies.length > MAX_IMPORT_LINES) {
      return err({
        kind: "ImportTooLarge",
        maxLines: MAX_IMPORT_LINES,
        maxBytes: MAX_IMPORT_BYTES,
      });
    }
    if (input.copies.some((copy) => !isValidQuantity(copy.quantity) || copy.quantity === 0)) {
      return err({ kind: "QuantityInvalid" });
    }
    if (input.copies.some((copy) => !isValidLocation(copy.location))) {
      return err({ kind: "LocationInvalid", maximum: MAX_REAL_LOCATION_LENGTH });
    }
    const normalizedCopies = input.copies.map((copy) =>
      copy.location !== undefined ? { ...copy, location: normalizeLocation(copy.location) } : copy,
    );

    return unitOfWork.run<ImportPlan, RecordRealProductPullsError>(
      async ({ realCollection, printingMatcher }) => {
        await realCollection.lock(actor.userId);
        const owned = await realCollection.findProduct(input.realProductId, actor.userId);
        if (owned === null) return err({ kind: "NotOwned" });

        const ids: PrintingId[] = [...new Set(normalizedCopies.map((copy) => copy.printingId))];
        const facts = await printingMatcher.facts(ids);
        for (const copy of normalizedCopies) {
          const printing = facts.get(copy.printingId);
          if (printing === undefined) return err({ kind: "PrintingNotFound" });
          if (!printing.finishes.includes(copy.finish)) {
            return err({ kind: "FinishNotAvailable", finishes: [...printing.finishes] });
          }
        }

        const now = clock.now();
        const current = await realCollection.copies(actor.userId);
        const plan = planImport(current, normalizedCopies, "add");
        await realCollection.apply(actor.userId, plan, now);
        await realCollection.recordProductPulls(owned.id, sumCopies(normalizedCopies), now);
        return ok(plan);
      },
    );
  }

  /**
   * Deletes a real product's record (rule 13). With `removeCards`, its known cards and any
   * recorded booster pulls are taken out of the real collection too, never below 0. Decks made
   * from it are left alone.
   */
  async function removeRealProduct(
    actor: Actor,
    input: RemoveRealProductInput,
  ): Promise<Result<ImportPlan, NotOwned | ProductUnavailable | ChoiceNeeded>> {
    return unitOfWork.run<ImportPlan, NotOwned | ProductUnavailable | ChoiceNeeded>(
      async ({ realCollection, productContents }) => {
        const owned = await realCollection.findProduct(input.realProductId, actor.userId);
        if (owned === null) return err({ kind: "NotOwned" });
        await realCollection.lock(actor.userId);

        let plan = planRemoval([], []);
        if (input.removeCards) {
          const loaded = await loadProductCards(productContents, owned.productId, owned.choices);
          if (loaded === null) return err({ kind: "ProductUnavailable" });
          if (!loaded.cards.ok) return loaded.cards;
          const pulls = await realCollection.productPulls(owned.id);
          const allCards = sumCopies([...loaded.cards.value.copies, ...pulls]);
          plan = planRemoval(await realCollection.copies(actor.userId), allCards);
          await realCollection.apply(actor.userId, plan, clock.now());
        }
        await realCollection.removeProduct(owned.id);
        return ok(plan);
      },
    );
  }

  return { addRealProduct, recordRealProductPulls, removeRealProduct };
}
