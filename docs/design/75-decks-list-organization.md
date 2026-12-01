# Design: decks list UI & organization (folders, tags, pinning, archiving)

- **Phase:** 75
- **Status:** Approved and built (2026-11-30)
- **Related ADRs:** 0003 (result types), 0005 (unit of work), 0006 (CQRS-lite reads), 0009 (lint-enforced boundaries), 0016 (client-safe module API), 0023 (design-first workflow)
- **Lesson:** no
- **Module page:** [decks-core.md](../modules/decks-core.md) (update when built)

## 1. Purpose & scope

Make `/decks` cleaner to scan and easier to organize as a player's deck collection grows. Players can:

- **Organize decks persistently** with named **folders** (0 or 1 per deck), freeform **deck tags** (multiple per deck), **pinning** (favorites that float to the top), and **archiving** (tucking retired decks out of the default view).
- **Scan decks at a glance** in a **card grid** (default) with commander art banners, color identity mana pips, commander names, target bracket, format, card count, ownership status, folder, and tags — or switch to a **compact list view**.
- **Find decks quickly** with client-side search (by deck name, commander name, or tag), filters (folder, format, color identity, tag, ownership status, pinned, drafts, archived), and sorting (recently updated, name, card count, shortage).
- **Act without opening every deck** via quick actions on each deck: pin/unpin, move to folder, edit tags, print proxies, duplicate, archive/unarchive, and delete (with confirmation).

**Out of scope:**

- Nested subfolders (folders are a single flat level).
- Manual drag-and-drop deck ordering (sorting + pinning + folders cover organization).
- Exposing private organization metadata (folders, tags, pinned, archived) on `/decks/shared` or public `/d/[token]` links.
- Folder/tag management via LLM/MCP tools (can be wired later if wanted; `list_decks` keeps its existing shape).

## 2. Ubiquitous language

| Term            | Meaning in this codebase                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------------------------- |
| **Deck folder** | A player-owned named group (`deck_folders`) that holds zero or more of that player's decks.                    |
| **Deck tag**    | A short freeform label on a deck (`decks.tags`, e.g. `"Playgroup"`, `"Budget"`), distinct from card line tags. |
| **Pinned**      | A favorite deck (`decks.pinned`) that floats to the top of active views and can be filtered directly.          |
| **Archived**    | A retired deck (`decks.archived`) hidden from the default active view and viewable under the Archived filter.  |

## 3. Domain model

New value object and entity in `src/modules/decks/core/domain/deck.ts` (or a dedicated `folders.ts` re-exported from `core/index.ts` and `core/client.ts`):

```ts
export type DeckFolderId = Brand<number, "DeckFolderId">;
export const DeckFolderId = {
  of(raw: number): DeckFolderId {
    /* positive safe integer */
  },
};

export type DeckFolder = Readonly<{
  id: DeckFolderId;
  ownerId: UserId;
  name: string;
}>;

export const MAX_FOLDERS = 30;
export const MAX_FOLDER_NAME_LENGTH = 40;
export const MAX_DECK_ORGANIZATION_TAGS = 10;
export const MAX_DECK_ORGANIZATION_TAG_LENGTH = 30;
```

Additions to `Deck`:

```ts
export type Deck = Readonly<{
  // ...existing fields...
  folderId: DeckFolderId | null;
  tags: readonly string[];
  pinned: boolean;
  archived: boolean;
}>;
```

New domain errors in `src/modules/decks/core/domain/errors.ts`:

```ts
export type FolderNotFound = Readonly<{ kind: "FolderNotFound" }>;
export type FolderNameInvalid = Readonly<{ kind: "FolderNameInvalid"; maximum: number }>;
export type FolderNameTaken = Readonly<{ kind: "FolderNameTaken"; name: string }>;
export type TooManyFolders = Readonly<{ kind: "TooManyFolders"; maximum: number }>;
```

Pure helpers:

- `checkFolderName(raw: string): Result<string, FolderNameInvalid>` — trims, requires 1–40 chars.
- `normalizeDeckTags(rawTags: readonly string[]): string[]` — trims, drops empties, slices to 30 chars, deduplicates case-insensitively (preserving first-seen casing), caps at 10 tags.

## 4. Invariants

1. **Folder name validity:** A folder name is 1–40 trimmed characters.
2. **Folder uniqueness:** A player cannot have two folders whose names match case-insensitively (`lower(name)` unique per `owner_id`).
3. **Folder cap:** A player may own at most `MAX_FOLDERS` (30) folders.
4. **Folder ownership:** A deck may only be assigned to `null` or a folder owned by the same player; assigning another player's or a nonexistent folder returns `FolderNotFound`.
5. **Safe folder deletion:** Deleting a folder unfiles its decks (`folder_id = null`) and never deletes the decks themselves.
6. **Deck tag normalization:** Every deck has at most 10 tags, each 1–30 trimmed characters, unique case-insensitively.
7. **Organization does not alter `updated_at`:** Changing a deck's `folderId`, `tags`, `pinned`, or `archived` preserves `updated_at` so "Recently updated" continues to reflect when the deck's cards or metadata were actually edited.
8. **Copies start clean:** Duplicating a deck creates an unpinned, unarchived, unfiled deck with empty tags.
9. **Archived decks still count toward `MAX_DECKS`:** `countFor` continues counting all owned decks so the 100-deck limit remains predictable.

## 5. Use cases

All use cases live in `src/modules/decks/core/application/` and operate only on the actor's own decks and folders.

| Use case       | Actor / authz   | Input                                              | Output         | Errors (`kind`)                                          | Transaction? |
| -------------- | --------------- | -------------------------------------------------- | -------------- | -------------------------------------------------------- | ------------ |
| `createFolder` | Signed-in owner | `{ name }`                                         | `DeckFolderId` | `FolderNameInvalid`, `FolderNameTaken`, `TooManyFolders` | Yes          |
| `renameFolder` | Signed-in owner | `{ folderId, name }`                               | `void`         | `FolderNotFound`, `FolderNameInvalid`, `FolderNameTaken` | Yes          |
| `deleteFolder` | Signed-in owner | `{ folderId }`                                     | `void`         | `FolderNotFound`                                         | Yes          |
| `organizeDeck` | Signed-in owner | `{ deckId, folderId?, tags?, pinned?, archived? }` | `void`         | `DeckNotFound`, `FolderNotFound`                         | Yes          |

Existing use cases (`copyDeck`, `deleteDeck`, `createDeck`) are reused directly for the quick actions (`Duplicate`, `Delete`, `Create deck`).

## 6. Ports

Extend `DeckRepository` (or add a sibling `DeckFolderRepository` on `DecksServices`):

```ts
export interface DeckFolderRepository {
  countFor(ownerId: UserId): Promise<number>;
  findOwned(folderId: DeckFolderId, ownerId: UserId): Promise<DeckFolder | null>;
  nameExists(ownerId: UserId, name: string, excludeId?: DeckFolderId): Promise<boolean>;
  create(input: { ownerId: UserId; name: string; at: Date }): Promise<DeckFolderId>;
  rename(folderId: DeckFolderId, name: string): Promise<void>;
  delete(folderId: DeckFolderId): Promise<void>;
}
```

And on `DeckRepository`:

```ts
/** Updates organization fields without touching `updated_at` or `deck_entries`. */
saveOrganization(
  deckId: DeckId,
  organization: Readonly<{
    folderId: DeckFolderId | null;
    tags: readonly string[];
    pinned: boolean;
    archived: boolean;
  }>,
): Promise<void>;
```

## 7. Persistence

In `src/modules/decks/core/infrastructure/schema.ts`:

- **New table `deck_folders`**:
  - `id bigserial primary key`
  - `owner_id text not null references players(user_id)`
  - `name text not null`
  - `created_at timestamptz not null`
  - Indexes: `deck_folders_owner_idx (owner_id)`, unique `deck_folders_owner_name_idx (owner_id, lower(name))`
  - Check: `char_length(name) between 1 and 40`
- **Columns added to `decks`**:
  - `folder_id bigint references deck_folders(id) on delete set null`
  - `tags text[] not null default '{}'::text[]`
  - `pinned boolean not null default false`
  - `archived boolean not null default false`
  - Index: `decks_folder_idx (folder_id)`

Migration is purely additive with safe defaults for existing decks (`folder_id = null`, `tags = '{}'`, `pinned = false`, `archived = false`).

## 8. Read models (queries)

In `src/modules/decks/core/queries/deck-lists.ts`:

- **`foldersFor(db, userId)`**: Returns `DeckFolderSummary[]` (`{ id, name }`, ordered by `lower(name), id`).
- **Enriched `DeckSummary`** returned by `decksFor(db, userId)`:
  - Existing: `id`, `name`, `format`, `cards`, `short`, `updatedAt`, `origin`, `visibility`, `usesRealCards`
  - Added:
    - `targetBracket: Bracket | null`
    - `folderId: number | null`
    - `tags: readonly string[]`
    - `pinned: boolean`
    - `archived: boolean`
    - `commanders: readonly { name: string; printingId: string }[]` (from `deck_entries` where `board = 'commander'`, resolving the pinned or player's most-special or standard printing for `/api/images/[printingId]/artCrop/front`)
    - `colorIdentity: readonly ManaColor[]` (ordered WUBRG; from commanders when present, otherwise union of non-maybeboard cards in the deck)
- `listDecks` (LLM tool) continues reading the existing subset of fields without breaking changes.

## 9. UI design (`/decks`)

1. **Header & Create Deck**:
   - Clean page header with title, concise subtitle, and compact secondary links (`Shared by playgroup`, `Cards to get`, `Find a commander`).
   - Inline or cleanly styled create-deck form preserving accessible labels (`Deck name`, `Format`, `Create deck`) so keyboard users and existing E2E flows work smoothly.
2. **Folder Bar**:
   - Horizontal scrollable pill bar: `All` (active count), `Unfiled` (when folders exist), each custom folder with its active deck count, `Drafts` (when any draft decks exist, synced with `?show=drafts` for backwards compatibility), and `Archived` (when any archived decks exist).
   - `+ New folder` button opens a compact native `<dialog>` to create/rename/delete folders.
3. **Search, Filter, Sort & View Toolbar**:
   - Search box (`Search decks, commanders, or tags…`).
   - Format dropdown (`All formats` + formats present in the player's decks).
   - Color identity filter toggles (`W`, `U`, `B`, `R`, `G`, `C`) using `ManaText`.
   - Tag dropdown (when any deck has tags), Ownership status (`All`, `All owned`, `Short cards`), and `Pinned only` toggle.
   - Sort dropdown: `Recently updated` (default), `Name (A–Z)`, `Most cards`, `Most short`. Pinned decks float to the top within the current sort.
   - View mode toggle (`Grid` / `List`), persisted in `localStorage`.
4. **Deck Card (Grid view — default)**:
   - Responsive CSS grid (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`).
   - Top art banner (16:7 aspect ratio) showing the commander's `artCrop` image (`/api/images/[printingId]/artCrop/front`) with a subtle bottom gradient scrim, or a clean color-tinted placeholder when there is no commander.
   - Top-right pin button (always keyboard-reachable) and quick-actions menu button (`⋯`, native Popover / accessible menu with viewport-aware positioning).
   - Body: Deck title link + color identity pips (`ManaText`), commander name subtitle, metadata row (format, card count, optional `B1`–`B5` bracket pill), status & badges (`all owned` / `short N`, `Shared`, `Draft`, `real cards`), folder pill + deck tag chips, and relative/local `updatedAt`.
5. **Deck Row (Compact list view)**:
   - Clean divided rows with small square commander art thumbnail (or color indicator), title + commander name, color pips, format + card count + bracket, folder/tag chips, status badge, updated time, pin button, and quick-actions menu.
6. **Quick Actions Menu & Modals**:
   - `Pin / Unpin` (instant server action)
   - `Move to folder…` (compact `<dialog>` or inline submenu)
   - `Edit tags…` (compact `<dialog>` with existing tags as removable chips + quick-add input + suggestions from tags used on other decks)
   - `Print proxies` (direct link to `/decks/[id]/print`)
   - `Duplicate` (calls existing `copyDeckAction`)
   - `Archive / Unarchive` (instant server action)
   - `Delete` (opens confirmation `<dialog>`, then calls `deleteDeckAction`)

## 10. Patterns applied

- **CQRS-lite reads (ADR 0006):** `decksFor` and `foldersFor` query Postgres directly into flat view models without hydrating `Deck` aggregates.
- **Result types & Unit of Work (ADR 0003, 0005):** All mutations return `Result` unions and run inside `unitOfWork.run`.
- **Client-safe module API (ADR 0016):** Pure tag/folder validation helpers and constants export from `@/modules/decks/client` for client components.
- **Native web primitives:** Native `<dialog>` (`src/ui/dialog.tsx`) for create/manage folder, edit tags, and delete confirmation; native Popover / accessible menu for per-deck quick actions.

## 11. Test plan

- **Domain unit tests:** `checkFolderName`, `normalizeDeckTags` (trimming, casing, dedupe, 10-tag cap, 30-char cap), pure client filter/sort helper.
- **Use-case tests (fakes):** `createFolder` (valid, invalid name, duplicate case-insensitive name, 30-folder cap), `renameFolder`, `deleteFolder` (unfiles decks), `organizeDeck` (pin, archive, tags, move to own folder, reject other player's folder, preserves `updatedAt`).
- **Integration tests:** Drizzle `DeckFolderRepository`, `saveOrganization`, `decksFor` returning commanders + `artCrop` printing IDs + `colorIdentity` + `targetBracket` + organization fields, and `ON DELETE SET NULL` when deleting a folder.
- **E2E touchpoints:** Existing `04-decks.spec.ts` continues to pass; add coverage for creating a folder, moving a deck, adding tags, pinning, archiving, searching/filtering, and toggling grid/list view.

## 12. Open questions

1. Should we also add a **"Manage folders"** button right next to the folder pills, or keep folder rename/delete inside a small menu on each folder pill? (Proposal: a compact "Manage folders" dialog triggered from the folder bar so the bar stays uncluttered.)
2. When you click **Duplicate** on a deck from `/decks`, should it stay on `/decks` (so you can see the copy in your list) or navigate straight into the new deck's builder (matching how `copyDeckAction` behaves on shared decks)?
