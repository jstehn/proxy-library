# Design: Deck Ownership, Contested Cards & Binder Tracking

- **Phase:** Project #41 (Tasks #174, #176, #175, #77, #151)
- **Status:** **Approved**
- **Related ADRs:** 0003, 0006, 0009, 0011, 0016, 0026, 0029
- **Lesson:** no
- **Module page:** `docs/modules/real-collection.md`, `docs/modules/decks-core.md`

> **Changed since (2026-12-13):** the contested-card badges, tooltips and deck-page summary (item 2
> below) were built and then removed the same day (`e8b7e2f0`). The `contestedCards` query and the pure
> functions behind it are still in the code, but no page uses them. Locations, strict ownership and
> "Wish for the maybeboard" are as described. Current rules: `decks-core.md` rule 1 and
> `real-collection.md` rule 3.

## 1. Purpose & scope

This feature adds four cohesive ownership and physical-tracking capabilities across the real collection and deck builder:

1. **Physical binder/box `location` on `real_cards` (#176):** Players can record where their physical copies live (e.g., `"Binder A"`, `"Bulk Box 2"`), import locations from ManaBox (`Binder Name`) and our own full CSV export (`Location`), edit locations on a card's page, and see locations in the real collection, `Cards to get`, and deck builder checklists.
2. **Contested cards across active decks (#175):** Players can see when a card's total demand across their non-archived decks (`board <> 'maybe'`) exceeds their owned copies (virtual + real), surfaced as a `"Used in N decks (own M)"` badge/tooltip in the deck view and deck builder.
3. **Optional strict ownership mode per deck (#77):** A per-deck `strict_ownership` flag (off by default) that excludes copies already used by other active decks from this deck's available count (`available = free`), so contested copies show up as `Short` in strict mode.
4. **"Wish for the maybeboard" (#151):** A one-click action on the deck page to add unowned/short maybeboard cards to the player's wishlist, alongside `"Wish for what it's short"`.

**Out of scope:** Physical location tracking for virtual/game cards (`collection_cards`), per-copy split locations for the same `(user_id, printing_id, finish)` row, and automatic deck-priority ordering for strict ownership (each strict deck treats copies used in other active decks as unavailable).

## 2. Ubiquitous language

| Term             | Meaning in this codebase                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------------- |
| Location         | Optional free-text label (trimmed, 1–100 characters) on a `real_cards` row saying where physical copies sit |
| Contested card   | An oracle card whose combined demand across 2+ non-archived decks (`board <> 'maybe'`) exceeds owned copies |
| Strict ownership | Per-deck boolean (`strict_ownership`); when true, copies used in other active decks do not count as owned   |
| Active deck      | A deck with `archived = false`                                                                              |

## 3. Domain model

### `collection/real`

```ts
export const MAX_REAL_LOCATION_LENGTH = 100;

export type RealCopy = RealCopyKey &
  Readonly<{
    quantity: number;
    /** Optional physical binder/box location (undefined = unchanged on update, null = cleared). */
    location?: string | null;
  }>;

export type LocationInvalid = Readonly<{ kind: "LocationInvalid"; maximum: number }>;
```

### `decks/core`

```ts
export type Deck = Readonly<{
  // ...existing fields...
  /** When true, copies used by other active decks do not count as available here. */
  strictOwnership: boolean;
}>;

export type DeckDemand = Readonly<{
  deckId: number;
  deckName: string;
  quantity: number;
}>;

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
```

## 4. Invariants

1. **Location bounds:** A `real_cards.location` value is either `null` or trimmed text of 1 to 100 characters (`MAX_REAL_LOCATION_LENGTH`). Whitespace-only input normalizes to `null`. Longer strings fail with `LocationInvalid` on manual edits and are truncated to 100 characters on CSV import.
2. **Location preservation:** Adjusting a real copy's quantity (`setRealCopies` with `location === undefined`) preserves its existing `location`. Moving a real copy to another printing (`changeRealPrinting`) carries its location if the target row has none.
3. **Import location semantics:** ManaBox CSV reads `Binder Name`; our full CSV reads `Location`. In `add` mode, an imported non-null location updates the row while a missing/empty location preserves any existing location. In `replace` mode, the imported location (or `null`) becomes the row's location.
4. **Contested card definition:** A card (excluding basic lands) is contested iff at least 2 non-archived decks request it on counted boards (`board <> 'maybe'`) and `sum(deck.quantity) > owned`. Archived decks and maybeboards never contribute to contention.
5. **Strict ownership:** When `deck.strictOwnership` is `false` (default), `available = owned` (unchanged behavior). When `true`, `available = free = max(0, owned - usedInOtherActiveDecks)`. Basic lands remain exempt from ownership checks.
6. **Maybeboard wishing:** `wishForMaybeboardAction` considers only non-basic cards on `board === 'maybe'` where `available < quantity`, adding/raising cheapest any-printing wishes via `capabilities.wishlist.wishForCards`.
7. **Module boundaries (ADR 0009):** `decks` reads `collection/real` only via its public API (`@/modules/collection/real`) or existing SQL read boundary (`real_cards`). Client components import pure code only from `@/modules/<module>/client`.

## 5. Use cases

| Use case                  | Actor / authz | Input                                         | Output              | Errors (`kind`)                                                                | Transaction? |
| ------------------------- | ------------- | --------------------------------------------- | ------------------- | ------------------------------------------------------------------------------ | ------------ |
| `setRealLocation`         | Owner only    | `{ printingId, finish, location }`            | `RealCopy`          | `NotOwned`, `LocationInvalid`                                                  | Yes          |
| `setRealCopies`           | Owner only    | `{ printingId, finish, quantity, location? }` | `RealCopy`          | `PrintingNotFound`, `FinishNotAvailable`, `QuantityInvalid`, `LocationInvalid` | Yes          |
| `updateDeck`              | Owner only    | `{ deckId, ..., strictOwnership? }`           | `void`              | `DeckNotFound`, `NameInvalid`, `TargetBracket*`                                | Yes          |
| `wishForMaybeboardAction` | Owner only    | `{ deckId }`                                  | `ShortCardsOutcome` | `DeckGone`, `NotInCatalog`                                                     | Via wishlist |

## 6. Persistence

Single Drizzle migration `drizzle/0071_*.sql`:

- `real_cards`:
  - `location text` (nullable)
  - `CHECK (location IS NULL OR char_length(location) BETWEEN 1 AND 100)` (`real_cards_location_length`)
- `decks`:
  - `strict_ownership boolean NOT NULL DEFAULT false`

## 7. Read models (queries)

- `realCollection.locationsOf(actor, printingId)`: returns `Partial<Record<Finish, string | null>>` for the card page's `RealCopiesBox`.
- `realCollection.locationsByOracle(actor, oracleIds)`: returns `Map<string, string[]>` of distinct non-null binder/box locations per oracle card for `Cards to get` and deck checklist views.
- `realCollection.page` & `realCollection.exportRows`: surface `location` on `CollectionRow` / `CollectionExportRow` via `CopiesSource.location`.
- `decks.contestedCards(actor)`: returns `ContestedCard[]` for all contested cards across the player's non-archived decks.
- `decks.deckView` & `decks.decksFor`: exclude archived decks from `otherDecks` / `free` calculations, select `strict_ownership`, and compute `short` using `free` when `strict_ownership` is enabled.

## 8. Patterns applied

- **Result types (ADR 0003):** `LocationInvalid` and `NotOwned` returned as `{ kind }` unions.
- **Strategy pattern:** CSV readers (`CSV_FORMATS` in `readers.ts`) extended cleanly with `location` extraction for ManaBox and `ours`.
- **Shared pure domain:** `contestedCopies`, `contestedLineSummary`, `effectiveOwned`, and `maybeboardNeeds` run identically on server and browser (`decks/core/client.ts`).
- **Thin adapters (ADR 0026):** Server actions validate with Zod and delegate to use cases and `reads`.

## 9. Test plan

- **Domain unit tests:**
  - `collection/real`: `normalizeLocation`, `isValidLocation`, ManaBox `Binder Name` and `ours` `Location` CSV parsing, `planImport` add/replace location behavior.
  - `decks/core`: `contestedCopies`, `contestedLineSummary`, `effectiveOwned`, `problemsOfLines` with `strictOwnership: true/false`, `maybeboardNeeds`.
- **Use-case tests (fakes):**
  - `real-collection.test.ts`: `setRealLocation`, preserving location on `setRealCopies` quantity update, carrying location on `changeRealPrinting`, importing locations via `applyImport`.
  - `decks.test.ts`: toggling `strictOwnership` via `updateDeck`.
