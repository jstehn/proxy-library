import type { PrintingId, SealedProduct, SealedProductId, SetCode } from "@/modules/catalog";
import { type Clock, type UnitOfWork, type UserId } from "@/shared/kernel";
import { type Finish } from "@/shared/mtg";
import type { RealCopy, RealCopyKey } from "../domain/copies";
import type { ImportPlan } from "../domain/import-plan";
import type { CatalogMatches } from "../domain/match";
import type { ProductDeckList, VariableChoices } from "../domain/product-cards";
import type { ImportLine } from "../domain/readers";

// Ports: what the real collection's use cases need from outside (design doc 16, section 8).

/**
 * Rule 6: what the collection looked like when a preview was made. Any change (a new row, a
 * deleted one, a new quantity) changes it.
 */
export type CollectionVersion = Readonly<{ updatedAt: string | null; rows: number }>;

/** A real product as recorded (section 15). */
export type RealProduct = Readonly<{
  id: number;
  userId: UserId;
  productId: SealedProductId;
  choices: VariableChoices;
}>;

/** An individual serialized card copy owned for real, e.g. #127/500 (Task #68). */
export type SerializedCopy = Readonly<{
  id: number;
  userId: UserId;
  printingId: PrintingId;
  finish: Finish;
  serialNumber: number;
  maxSerial: number;
  location: string | null;
  addedAt: Date;
}>;

/** Input for creating a new serialized copy row. */
export type NewSerializedCopy = Readonly<{
  userId: UserId;
  printingId: PrintingId;
  finish: Finish;
  serialNumber: number;
  maxSerial: number;
  location: string | null;
  addedAt: Date;
}>;

export interface RealCollectionRepository {
  /**
   * Holds this player's real collection until the transaction ends, so two tabs can't change it
   * at once (rule 6). Every write below runs after it.
   */
  lock(userId: UserId): Promise<void>;
  copies(userId: UserId): Promise<RealCopy[]>;
  version(userId: UserId): Promise<CollectionVersion>;
  /** Sets one row's quantity; 0 deletes it. */
  set(userId: UserId, copy: RealCopy, at: Date): Promise<void>;
  apply(userId: UserId, plan: ImportPlan, at: Date): Promise<void>;
  /** Deletes every row (including serialized copies). Returns how many `real_cards` rows. */
  clear(userId: UserId): Promise<number>;
  setShared(userId: UserId, isShared: boolean, at: Date): Promise<void>;
  addProduct(
    userId: UserId,
    productId: SealedProductId,
    choices: VariableChoices,
    at: Date,
  ): Promise<number>;
  /** The real product, if it exists and belongs to this player. */
  findProduct(realProductId: number, userId: UserId): Promise<RealProduct | null>;
  removeProduct(realProductId: number): Promise<void>;
  /** Records cards pulled from boosters inside a real product (Task #90). */
  recordProductPulls(realProductId: number, copies: readonly RealCopy[], at: Date): Promise<void>;
  /** All cards previously recorded as pulled from this real product. */
  productPulls(realProductId: number): Promise<RealCopy[]>;
  /** All serialized copies this player owns for one printing and finish. */
  serializedCopies(userId: UserId, key: RealCopyKey): Promise<SerializedCopy[]>;
  /** One serialized copy, if it exists and belongs to this player. */
  findSerializedCopy(copyId: number, userId: UserId): Promise<SerializedCopy | null>;
  /** Inserts a serialized copy and returns the stored record. */
  addSerializedCopy(copy: NewSerializedCopy): Promise<SerializedCopy>;
  /** Deletes a serialized copy by id. */
  removeSerializedCopy(copyId: number): Promise<void>;
  /** Updates the physical location of a serialized copy. */
  setSerializedCopyLocation(copyId: number, location: string | null): Promise<void>;
}

/** What a printing is, for checking a row: its card, finishes, and whether it is serialized. */
export type PrintingFacts = Readonly<{
  oracleId: string;
  finishes: readonly Finish[];
  isSerialized: boolean;
}>;

/** Reads the catalog's printings (CQRS-lite: its tables, not its code). */
export interface PrintingMatcher {
  /** Every printing the lines could mean, read in one query for the whole import. */
  candidates(lines: readonly ImportLine[]): Promise<CatalogMatches>;
  /** Facts about these printings; unknown ids are missing from the map. */
  facts(printingIds: readonly PrintingId[]): Promise<Map<PrintingId, PrintingFacts>>;
}

/** Sealed products and precon lists from the catalog (the same reads inventory makes). */
export interface ProductContents {
  products(productIds: readonly SealedProductId[]): Promise<Map<SealedProductId, SealedProduct>>;
  deckCards(setCode: SetCode, deckName: string): Promise<ProductDeckList | null>;
}

export type RealCollectionServices = {
  realCollection: RealCollectionRepository;
  printingMatcher: PrintingMatcher;
  productContents: ProductContents;
};

export type RealCollectionDependencies = {
  unitOfWork: UnitOfWork<RealCollectionServices>;
  clock: Clock;
};

export type { RealCopyKey };
