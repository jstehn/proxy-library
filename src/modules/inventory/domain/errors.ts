// Every expected failure in the inventory module.
export type ItemNotFound = Readonly<{ kind: "ItemNotFound" }>;
export type AlreadyOpened = Readonly<{ kind: "AlreadyOpened" }>;
/** Held by an open draft lobby (BYOP): can't be opened or reserved again until released. */
export type ItemReserved = Readonly<{ kind: "ItemReserved" }>;
/** Not reserved by the given reference, so it can't be released by it. */
export type ItemNotReserved = Readonly<{ kind: "ItemNotReserved" }>;
/** A pack doesn't match the set or booster type a draft needs. */
export type PackMismatch = Readonly<{ kind: "PackMismatch" }>;
/** A pack whose booster recipe is gone from the catalog. */
export type BoosterUnavailable = Readonly<{ kind: "BoosterUnavailable" }>;
/** A deck whose deck list is gone from the catalog. */
export type DeckUnavailable = Readonly<{ kind: "DeckUnavailable" }>;
/** A product (or a product inside it) that is gone from the catalog. */
export type ProductUnavailable = Readonly<{ kind: "ProductUnavailable" }>;
/** Opening it would give nothing: an empty product, deck or pack. Always a data problem, never a
 * normal outcome, so it's refused and the item stays unopened. */
export type NothingInside = Readonly<{ kind: "NothingInside" }>;
/** Not a booster pack (a product or a deck), where only a pack will do (a Lore Seeker's pack). */
export type NotAPack = Readonly<{ kind: "NotAPack" }>;
