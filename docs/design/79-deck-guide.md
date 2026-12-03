# Design: Printable & Exportable Deck Guide

- **Phase:** 79
- **Status:** Approved
- **Related ADRs:** 0023, 0026, 0029
- **Lesson:** yes (document IR with discriminated unions, multi-target pure emitters for Markdown/HTML, low-level PDF `/Outlines` bookmark tree in `pdf-lib`)
- **Module page:** `docs/modules/decks-core.md` (and a short section in `docs/modules/decks-proxies.md` or a new `docs/modules/decks-guide.md`)

## 1. Purpose & scope

Generates a printable, self-contained **Deck Guide** for any deck a user is allowed to view (owner, shared playgroup viewer, or public link visitor). From one canonical structured document model, the feature produces:

1. **In-app print preview** (`/decks/[id]/guide` and `/d/[token]/guide`) with live option toggles and browser printing (`@media print`).
2. **Markdown export (`.md`)** suitable for Obsidian, GitHub, Notion, or Moxfield.
3. **Standalone HTML export (`.html`)** with embedded print-friendly CSS, a clickable table of contents, and internal `[[Card Name]]` jump links to the card's entry in the deck list.
4. **Bookmarked PDF export (`.pdf`)** rendered server-side with `pdf-lib` and a real PDF `/Outlines` bookmark tree so viewers show a navigable sidebar.

**Out of scope:**

- Editing the deck, primer, profile, or card notes (handled by `decks/building` and the builder UI).
- Printing cuttable card proxies or token art sheets (handled by `decks/proxies`).
- Persisting per-deck guide export preferences in the database (options live in URL search params so a configured guide link can be shared or bookmarked directly).

## 2. Ubiquitous language

| Term            | Meaning in this codebase                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------------------------- |
| Deck guide      | A structured, human-readable document combining a deck's metadata, plan, primer, combos, list, stats, tokens.  |
| Guide options   | The viewer-chosen toggles (grouping, card notes, optional sections, paper size) parsed from query parameters.  |
| Guide document  | The pure, format-agnostic intermediate representation (`GuideDocument`) built once and emitted to MD/HTML/PDF. |
| Assigned header | A deck's custom heading (`DeckLine.heading`, design doc 34); unheaded cards fall back to card type.            |
| PDF outline     | A real `/Outlines` bookmark hierarchy embedded in the PDF catalog, pointing at exact page + Y coordinates.     |

## 3. Domain model

New sub-area `src/modules/decks/guide/` following `decks/` area conventions. Pure grouping (`groupsByHeading`, `groupsOf`, `groupsByRole`) and primer parsing (`parsePrimer`, `parseInline`) move to `src/modules/decks/core/domain/` so the builder and the guide share one implementation ("one job, one home").

```ts
export type GuideGrouping = "headings" | "type" | "role";
export type GuideFormat = "md" | "html" | "pdf";
export type GuidePaper = "letter" | "a4";

export type GuideOptions = Readonly<{
  /** Default: "headings" (assigned headings sorted by MV, unheaded fallback to card type sorted by MV). */
  grouping: GuideGrouping;
  includeCardNotes: boolean; // default: true
  includePlan: boolean; // default: true (plan, winCons, keyCards, mulligan, pilotNotes)
  includePrimer: boolean; // default: true
  includeCombos: boolean; // default: true (declared + detected)
  includeStats: boolean; // default: true
  includeTokens: boolean; // default: true
  includeAvoid: boolean; // default: false
  includeSideboard: boolean; // default: true
  includeMaybeboard: boolean; // default: false
  includeToc: boolean; // default: true
  paper: GuidePaper; // default: "letter"
}>;

export type GuideTocEntry = Readonly<{
  id: string;
  title: string;
  level: 1 | 2;
}>;

export type GuideDeckGroup = Readonly<{
  id: string;
  title: string;
  cardCount: number;
  lines: readonly GuideCardEntry[];
}>;

export type GuideCardEntry = Readonly<{
  anchorId: string;
  quantity: number;
  name: string;
  manaCost: string;
  manaValue: number;
  typeLine: string;
  note: string | null;
}>;

export type GuideSection =
  | Readonly<{
      kind: "plan";
      id: string;
      title: string;
      plan: string | null;
      winCons: readonly string[];
      keyCards: readonly NamedLine[];
      mulligan: string | null;
      pilotNotes: string | null;
    }>
  | Readonly<{
      kind: "primer";
      id: string;
      title: string;
      blocks: readonly PrimerBlock[];
      subheadings: readonly GuideTocEntry[];
    }>
  | Readonly<{
      kind: "combos";
      id: string;
      title: string;
      declared: readonly string[];
      detected: readonly DeckCombo[];
    }>
  | Readonly<{
      kind: "deckList";
      id: string;
      title: string;
      commanders: readonly GuideCardEntry[];
      groups: readonly GuideDeckGroup[];
    }>
  | Readonly<{
      kind: "stats";
      id: string;
      title: string;
      stats: DeckStats;
      format: Format;
      odds: OpeningHandOdds | null;
    }>
  | Readonly<{ kind: "tokens"; id: string; title: string; tokens: readonly TokenLine[] }>
  | Readonly<{ kind: "avoid"; id: string; title: string; items: readonly NamedLine[] }>;

export type GuideDocument = Readonly<{
  deckName: string;
  formatLabel: string;
  ownerName: string;
  commanderNames: readonly string[];
  colorIdentity: readonly Color[];
  cardCount: number;
  targetBracket: number | null;
  estimatedBracket: number | null;
  generatedAtIso: string;
  includeToc: boolean;
  toc: readonly GuideTocEntry[];
  sections: readonly GuideSection[];
  /** Lowercase card name -> anchorId in the deck list, for [[Card Name]] links. */
  cardAnchors: ReadonlyMap<string, string>;
}>;
```

## 4. Invariants

1. **Default grouping order:** With `grouping: "headings"`, main-deck cards with an assigned heading appear first in the deck's heading order, each group sorted by mana value ascending then name ascending; unheaded main-deck cards follow grouped by card type (`TYPE_ORDER`, then `Other`), each sorted by mana value ascending then name ascending. If a deck has no assigned headings, this naturally produces card-type groups sorted by mana value.
2. **Empty sections are omitted:** A section with no content (e.g., no primer text, no combos, no tokens, no `avoid` entries, empty sideboard) is omitted from `sections`, `toc`, and PDF bookmarks, even when its option toggle is enabled.
3. **Card notes are strictly opt-in/opt-out:** When `includeCardNotes` is `false`, `GuideCardEntry.note` is always `null` and no note text appears in Markdown, HTML, or PDF output.
4. **HTML safety:** `renderGuideHtml` escapes all dynamic text (deck name, owner name, card names, notes, primer text, combo steps) and never injects raw HTML from user input.
5. **Deterministic anchors & TOC:** Every `GuideTocEntry.id` matches a section or group heading anchor in HTML and corresponds to an outline entry in the PDF bookmark tree; anchor slugs are deduplicated deterministically (`plan`, `plan-2`).
6. **PDF bookmark tree validity:** Every outline entry in the generated PDF points to a valid page reference and Y coordinate within that page, and `document.catalog` sets `/PageMode /UseOutlines` whenever at least one bookmark exists.
7. **Viewer authorization parity:** Anyone who can view the deck (owner, signed-in playgroup member for a `"shared"` deck, or anonymous visitor with a valid public link token) can preview and download the guide; private decks and revoked/unknown tokens return `404`.
8. **Safe download filenames:** Exported filenames strip characters unsafe for HTTP headers / filesystems and fall back to `"deck-guide.<ext>"`.

## 5. Use cases

| Use case               | Actor / authz                                       | Input                 | Output                            | Errors (`kind`) | Transaction? |
| ---------------------- | --------------------------------------------------- | --------------------- | --------------------------------- | --------------- | ------------ |
| `loadDeckGuide`        | Signed-in owner or shared viewer (`asViewer: true`) | `{ deckId, options }` | `GuideDocument`                   | `DeckNotFound`  | No           |
| `renderDeckGuidePdf`   | Signed-in owner or shared viewer                    | `{ deckId, options }` | `{ fileName, bytes: Uint8Array }` | `DeckNotFound`  | No           |
| `loadPublicDeckGuide`  | Visitor or signed-in user with public `token`       | `{ token, options }`  | `GuideDocument`                   | `DeckNotFound`  | No           |
| `renderPublicGuidePdf` | Visitor or signed-in user with public `token`       | `{ token, options }`  | `{ fileName, bytes: Uint8Array }` | `DeckNotFound`  | No           |

Markdown and HTML rendering are pure domain functions (`renderGuideMarkdown`, `renderGuideHtml`) invoked directly on the `GuideDocument` returned by `loadDeckGuide` / `loadPublicDeckGuide`.

## 6. Ports

```ts
export interface GuidePdfRenderer {
  render(document: GuideDocument, paper: GuidePaper): Promise<Uint8Array>;
}
```

- **Production adapter:** `pdfLibGuideRenderer()` in `src/modules/decks/guide/infrastructure/pdf-lib-guide-renderer.ts`. Uses `pdf-lib` (`StandardFonts.Helvetica`, `HelveticaBold`, `HelveticaOblique`, `Courier`) plus the bundled `mana.ttf` font (embedded via `@pdf-lib/fontkit`, reusing `symbolArt` from `decks/core/client`) to render graphical mana pips alongside card costs and color identity, `drawable()` text sanitization for WinAnsi characters, and a proper PDF `/Outlines` tree (`PDFDict` linked list with `/First`, `/Last`, `/Next`, `/Prev`, `/Parent`, `/Count`, `/Dest`).
- **Test fake:** `inMemoryGuidePdfRenderer` in `src/modules/decks/guide/testing/fakes.ts` for use-case unit tests; the real `pdfLibGuideRenderer` is tested directly in its own unit test by loading the output bytes back with `PDFDocument.load(...)` and asserting page count and `/Outlines` structure.

## 7. Persistence

None. No new tables or migrations.

- Reuses existing `decks.primer`, `decks.profileJson`, `decks.headings`, `decks.grouping`, `deck_entries.heading`, `deck_entries.note`, `deck_entries.board`.
- Adds one public-token read query `publicDeckProfile(db, token)` in `src/modules/decks/core/queries/deck-profile.ts` (exposed via `src/modules/decks/overview/queries/public.ts` and `bindPublicDb`, matching `publicDeck` and `publicDeckTokens` per design doc 67).

## 8. Read models & routes

### Authenticated routes (`/decks/[id]/...`)

- **`/decks/[id]/guide`** (`page.tsx` + client `GuideControls` component):
  - Loads `GuideDocument` via `capabilities.deckGuide(actor, { deckId, options })`.
  - Shows compact option checkboxes (Grouping select, Card notes, Plan, Primer, Combos, Stats, Tokens, Cards to avoid, Sideboard, Maybeboard, Table of contents, Paper size) that update URL query params.
  - Action bar: **Print** (`window.print()`), **Download PDF**, **Download HTML**, **Download Markdown**, **Copy Markdown**.
  - Renders the live guide preview cleanly; `@media print` hides site chrome and controls so browser printing produces a clean handout too.
- **`/decks/[id]/guide/download`** (`route.ts`):
  - Query params: `format=md|html|pdf` plus all `GuideOptions` params.
  - Returns `text/markdown; charset=utf-8`, `text/html; charset=utf-8`, or `application/pdf` with `Content-Disposition: attachment` and `Cache-Control: private, no-store`.

### Public link routes (`/d/[token]/...`)

- **`/d/[token]/guide`** (`page.tsx`): Same preview + controls component, backed by `capabilities.publicDeckGuide(token, options)` (visitor-accessible via `readPage({ allowVisitors: true })`).
- **`/d/[token]/guide/download`** (`route.ts`): Same download handler backed by `publicDeckGuide` / `publicDeckGuidePdf`.

### Entry points

- Link **"Deck guide"** in `/decks/[id]` header (both owner and shared views), `/decks/[id]/export`, and `/d/[token]` header.

## 9. Patterns applied

- **Ports & Adapters:** `GuidePdfRenderer` isolates `pdf-lib` in `infrastructure/`, keeping `domain/` 100% pure and Node-free.
- **One job, one home:** Shared `primer-text.ts` and `grouping.ts` in `decks/core/domain/` used by both the builder and `decks/guide`.
- **Thin adapters (ADR 0026):** Pages and route handlers parse query params, call one capability, and return the response.
- **Public read binding (doc 67, kind V):** Public guide reads take only `token` and are bound via `bindPublicDb`.
- **Injected `Clock`:** `generatedAtIso` comes from the injected `Clock`, keeping output deterministic in tests.

## 10. Test plan

- **Domain unit tests:**
  - `guide-options.test.ts`: query param parsing, defaults (`grouping: "headings"`, `includeCardNotes: true`, `includeAvoid: false`, `includeMaybeboard: false`), invalid value fallbacks.
  - `build-guide.test.ts`: default grouping (assigned headings → type fallback, sorted by MV then name), type & role grouping, card notes on/off, empty section omission, TOC generation, `[[Card Name]]` anchor map, deduplicated slugs.
  - `render-markdown.test.ts`: Markdown structure, headings, bold/list/card links, card notes formatting, stats/combos/tokens sections.
  - `render-html.test.ts`: standalone HTML structure, XSS escaping of all fields, internal `#card-...` links for `[[Card Name]]`, TOC anchor links, print stylesheet present.
- **Infrastructure unit tests:**
  - `pdf-lib-guide-renderer.test.ts`: renders a full multi-section guide (including long primer + 100-card Commander list to force multi-page layout) with `pdfLibGuideRenderer`, reloads via `PDFDocument.load`, and verifies: valid PDF, multiple pages, `/PageMode /UseOutlines`, `/Outlines` dictionary hierarchy matches `document.toc`, and Unicode sanitization doesn't throw.
- **Use-case tests (fakes):**
  - `deck-guide.test.ts`: owner access, shared viewer access, private deck rejected (`DeckNotFound`), public token access, invalid token rejected.
- **Integration / E2E touchpoints:**
  - `publicDeckProfile` integration test verifying valid token returns profile/primer and revoked/missing token returns `null`.
  - Verify `pnpm check` passes cleanly (typecheck, lint, cycles, format, unit tests, sizes, knip).

## 11. Decisions from review

1. **Mana symbols in PDF:** Embed `mana.ttf` via `@pdf-lib/fontkit` and draw graphical mana pips (using `symbolArt` from `decks/core/client`), matching the playtest proxy renderer.
2. **Access:** All viewers who can view the deck (owner, shared playgroup viewers, and public link visitors) can preview and export the guide.
3. **Export targets:** All three (`.md`, standalone `.html`, and bookmarked `.pdf`) plus in-app print preview in v1.
