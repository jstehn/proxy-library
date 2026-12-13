# The real collection

The cards a player really owns, kept apart from the game. Code: `src/modules/real-collection/` (P30
merges it with the game collection and keeps the purpose below inside the merged module, owner
answers 2026-11-19). Checked against `refactor/main` (2026-11-20) by the tests named in brackets.

## What it is for

1. **Real cards never touch the game:** no money, no ledger entries, no store, trades or packs, nothing
   in the activity feed. Decks are the one bridge: a deck with "use my real cards" on counts real copies
   plus game copies as owned (by card, any printing); with it off only game copies count. The shape of
   the boundary (today a lint rule: only `decks` imports `real-collection`) is P30's to keep. (doc 16 §5
   rules 1-2, §14.1)
2. **Resetting a player leaves the real collection alone;** deleting the account deletes it. (doc 16 §5
   rule 9, §14.7)

## Rows

3. **Quantities are whole numbers from 1 to 9,999 per row;** setting a row to 0 deletes it; a row can
   move to another printing of the same card, merging with what is there; a different card is refused.
   The finish must exist for that printing. Each row may also carry an optional physical `location`
   label (trimmed, 1-100 characters, e.g. "Binder A" or "Bulk Box 2"); quantity updates preserve it
   and printing moves carry it when the target has none. Condition and language are not tracked.
   (doc 16 §5 rules 3-4, §14.3, doc 81 §4; `real-collection.test.ts`)
4. **Only the owner can change a real collection** (every change acts on the actor only). Other
   players see it only while its owner has it **shared** (off by default), read only. (doc 16 §5 rule
   5, §14.4; `real-collection.test.ts`, `isShared`)
5. **Real products and booster pulls:** adding a precon or other product adds exactly its list (every
   board, nested products as many times as they nest), adding it twice doubles the cards, and any
   boosters inside the product are surfaced as structured booster counts (separate from non-card
   extras like spindowns). Players can record cards pulled from a product's boosters via
   `/collection/real/import?productId=<id>`, storing them in `real_product_pulls` and adding them to
   `real_cards`. Removing a product with "Also remove its cards" backs out both its known cards and
   its recorded booster pulls (never below 0); removing without keeps the cards. Nobody else can
   record pulls on or remove your product. (doc 16 §15, Project #45 Task #90; `real-collection.test.ts`,
   `product-cards.test.ts`)
6. **Serialized cards as individual copies:** printings with the `"serialized"` promo type track each
   owned copy individually in `real_serialized_copies` with its serial number (`1..maxSerial`,
   `maxSerial <= 999,999`, formatted as `#127/500`), unique per `(user, printing, finish, serial)`,
   and an optional per-copy physical location. Adding or removing a serialized copy keeps
   `real_cards.quantity` synced to the count of `real_serialized_copies` rows inside the same
   `realCollection.lock(userId)` transaction so collection pages, deck ownership, market values, and
   exports work seamlessly. (ADR 0011 option b, Project #45 Task #68; `serialized.test.ts`,
   `real-collection.test.ts`)

## Import

7. **Formats:** pasted lists, Moxfield and ManaBox CSV, and our own export; a CSV in an unrecognised
   format is refused; a list of names with commas is a list, not a CSV. (doc 16 §14.5;
   `readers.test.ts`)
8. **An import is all or nothing and applies exactly the preview the player confirmed:** the server
   plans again, and if the collection changed in between (another tab) nothing is saved and the new
   preview is shown; the confirmed printings are re-checked, so a tampered finish is refused. Add mode
   never removes anything; replace mode makes the collection exactly the file. (doc 16 §5 rule 6;
   `real-collection.test.ts`, `import-plan.test.ts`)
9. **Lines that do not match are skipped and listed,** never dropped silently; empty, oversized (more
   than 20,000 lines or 5 MB) and unrecognised imports are refused. (doc 16 §5 rules 7-8;
   `real-collection.test.ts`, `MAX_IMPORT_LINES`)
10. **Matching:** by Scryfall id exactly, even when the name differs; else by set and number, then set
    alone, then name; a name with no set takes the newest ordinary printing (promos and special
    treatments skipped, falling back to the newest printing when nothing is ordinary), without a
    "guessed" mark; the finish is respected; every paper set is matchable, as a reference set when not
    enabled. (doc 16 §14.2 and §14.6; `match.test.ts`, `reference-sets.test.ts`)

## Open decisions

None found. "Undo last import" is a deferred idea (doc 16 §14.8, `docs/future-ideas.md`).
