# Design: MCP deck analysis extensions & token budget

- **Phase:** 80
- **Status:** **Approved** (owner, 2026-12-11)
- **Related ADRs:** 0007 (external data ACL), 0009 (architecture boundaries), 0023 (design-first workflow), 0025 (Commander Spellbook), 0026 (capabilities & thin adapters), 0027 (versioned card features), 0029 (split decks)
- **Lesson:** yes (open-closed analyzer registry with typed dispatch; token-budgeted MCP protocol design; versioned card features vs scattered regexes; Postgres-backed external caches with dependency injection; analytic reveal-until probabilities vs Monte Carlo group odds)
- **Module pages:** [catalog.md](../modules/catalog.md), [card-features.md](../modules/card-features.md), [decks-core.md](../modules/decks-core.md), [decks-play.md](../modules/decks-play.md), [decks-scoring.md](../modules/decks-scoring.md), [llm-tools.md](../modules/llm-tools.md), [game-collection.md](../modules/game-collection.md)

---

## 1. Purpose & scope

Extend the Proxy Library MCP server with twelve deck-tuning capabilities surfaced during a real Commander deck-tuning session (Joven and Chandler mono-red artifacts), while enforcing a **hard token budget** across all new and existing MCP tools:

1. Cross-cutting token efficiency (`fields`, `knownCards` dedupe, `ifNoneMatch`, diff-only `edit_deck`/`update_deck`, compact encodings, batching, short tool descriptions + `help` tool, `bytes`/`approxTokens` reporting).
2. Twelve deck-tuning features: EDHREC salt scores, preview rules text & rulings, budget/buy-list deltas, MV-aware analysis, card-advantage classification, combat/voltron readiness, table disclosure notes, rules-interaction annotations, primer/note freshness, `draw_sample` named-group odds, similar-commander research, and owned-first functional search.

All new `get_deck` sections are opt-in via a pluggable `DeckAnalyzer` registry so default responses stay token-light, and every heuristic section carries an explicit one-line disclaimer (`"Heuristic — verify against oracle rules text."`).

**Out of scope:**

- Replacing the web UI deck builder panels (the new analyzers are exposed via MCP first; UI panels can consume the same capabilities later).
- Real-money checkout or live vendor scraping (all prices remain integer `Cents` from the existing catalog/store price feed).
- Non-Nix installation rewrite (already covered by `flake.nix` + `README.md` / `CONTRIBUTING.md`; we will verify `CONTRIBUTING.md` documents the plain `pnpm` path clearly alongside Nix).

---

## 2. Ubiquitous language

| Term                           | Meaning in this codebase                                                                                                                                                                            |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **DeckAnalyzer**               | A named, pluggable analysis unit registered in `AnalyzerRegistry` that inspects a loaded `DeckAnalysisContext` and returns a typed section payload for `get_deck include: [...]`.                   |
| **Token budget**               | Automated byte/token ceilings (`approxTokens = Math.ceil(bytes / 4)`) enforced by unit tests on tool payloads and tool descriptions.                                                                |
| **Salt score**                 | EDHREC community vote on a 0–4 scale for how "feel-bad" a card is, extracted server-side from `json.edhrec.com/pages/cards/<slug>.json` and cached for 7 days.                                      |
| **Top 100 salt list**          | EDHREC's current Top 100 saltiest cards and the 100th card's threshold score, cached for 24 h.                                                                                                      |
| **Buy-list**                   | Unowned cards in a deck (`missing > 0` under the deck's `usesRealCards` rule), priced at their cheapest available printing in integer `Cents`.                                                      |
| **Per-deck price cap**         | Optional `maxCardPriceCents` on `DeckPlan` (e.g. `2000` for \$20/card) used to flag expensive additions during `edit_deck` previews.                                                                |
| **True card advantage**        | Cards that generate net +1 or more cards over time (repeatable engines or one-shot bursts), distinct from filtering (loot/rummage/cantrip), recursion, theft, and 0.5-weight "may draw" riders.     |
| **Reveal-until hit rate**      | Analytic probability distribution for effects like Audacious Reshapers or Polymorph based on the deck's exact card composition (expected cards revealed/self-damage, `P(MV >= 5)`, land hit share). |
| **Card group (`draw_sample`)** | A named set of card names evaluated in `draw_sample` for per-group hit odds by turn N and boolean `AND` combinations across groups.                                                                 |

---

## 3. Token budget architecture (cross-cutting)

Every new and updated MCP tool obeys these eleven rules, implemented centrally in `src/app/_llm-tools/` helpers so individual presenters stay small:

| #   | Rule                                      | Concrete design                                                                                                                                                                                                                                                                                                                          |
| --- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Summary first, drill down on request**  | Default output is counts and the top few items; full lists require an explicit flag (e.g. `detail: "full"`, `includeNames: true`) or a `cards: [...]` filter.                                                                                                                                                                            |
| 2   | **Field selection**                       | `fields?: string[]` on `get_deck`, `get_cards`, and `search_cards` projects each card record to only requested fields (e.g. `["name", "mv", "salt"]`).                                                                                                                                                                                   |
| 3   | **Diffs, not echoes**                     | `edit_deck` and `update_deck` return only what changed, stat deltas (curve, roles, price, salt, buylist), and the new `fingerprint`. Quantity changes are listed only where `beforeQuantity !== afterQuantity`. Metadata-only edits (notes/headings/tags/role/pinned) collapse into a single summary string (e.g. `"74 notes updated"`). |
| 4   | **Stateless text dedupe**                 | Client-declared `knownCards?: string[]` (no MCP session IDs) accepted on `edit_deck`, `get_cards`, `get_deck`, and `search_cards`. When a card is in `knownCards`, rules text, rulings, and long notes are replaced with `"(text unchanged)"`. Pass `force: true` to always resend full text (e.g. after context compaction).            |
| 5   | **Conditional fetch & fingerprint diff**  | `get_deck` accepts `ifNoneMatch?: string` (deck fingerprint): when unchanged, returns `{ unchanged: true }` (< 20 tokens). Works across chats/reconnects with no session. Optional `sinceFingerprint?: string` (via `deck_snapshots`) returns only changes since a prior version.                                                        |
| 6   | **Server-side enrichment**                | EDHREC salt, Top 100 salt, Scryfall rulings, and prices are fetched and cached in Postgres on the server; tools return only extracted numbers/summaries.                                                                                                                                                                                 |
| 7   | **Compact encodings**                     | Short stable keys; omit `null`/empty fields; integer `Cents`; percentages rounded to whole numbers; compact card lines (`"Bosh, Iron Golem · 8 · art-cre · owned"`) where full objects aren't requested.                                                                                                                                 |
| 8   | **Caps and cursors**                      | Default cap 10–20 items with `next` cursor on all lists (`buylist`, `similarTo`, `search_cards`, etc.). Primer, transcripts, and comments are never inlined by default.                                                                                                                                                                  |
| 9   | **Batching**                              | `rules_lookup` accepts `queries?: string[]` (up to 10 rules/terms in one call) in addition to single `query`; `get_cards` already batches up to 100 cards (including salt).                                                                                                                                                              |
| 10  | **Short tool descriptions + `help` tool** | Every MCP tool's `description` is kept under **120 words** (enforced by a unit test). Extended usage guides, cookbook examples, and field tables move into a read-only `help` tool (`topic?: string`) called on demand.                                                                                                                  |
| 11  | **Report size**                           | Response wrapper in `src/app/_llm-tools/cap-response.ts` attaches `_size: { bytes, approxTokens }` when payload exceeds 2,048 bytes (where `approxTokens = Math.ceil(bytes / 4)`), never inflating tiny responses like `{ unchanged: true }`.                                                                                            |

---

## 4. Architecture & Domain Model

### 4.1 Pluggable `DeckAnalyzer` protocol (Open-Closed)

New sub-area `src/modules/decks/analysis/` (following ADR 0029):

```ts
export type AnalyzerKind = "heuristic" | "factual";

export const HEURISTIC_NOTE = "Heuristic — verify against oracle rules text.";

export type DeckAnalysisContext = Readonly<{
  overview: DeckOverview;
  profile: DeckPlan | null;
  featuresByOracleId: ReadonlyMap<string, CardFeatures>;
  saltByOracleId?: ReadonlyMap<string, CardSalt>;
  saltTop100?: SaltTop100Snapshot | null;
  combos?: readonly DeckCombo[];
  pricesByOracleId?: ReadonlyMap<string, Cents | null>;
  options?: Readonly<{
    includeNames?: boolean;
    limit?: number;
    cursor?: number;
  }>;
}>;

export type AnalyzerOutput<Payload> = Readonly<{
  note?: string; // Populated with HEURISTIC_NOTE when kind === "heuristic"
  data: Payload;
}>;

export interface DeckAnalyzer<Name extends string = string, Payload = unknown> {
  readonly name: Name;
  readonly kind: AnalyzerKind;
  readonly requires?: Readonly<{
    salt?: boolean;
    combos?: boolean;
    prices?: boolean;
  }>;
  analyze(context: DeckAnalysisContext): Payload;
}
```

- `createAnalyzerRegistry(analyzers)` registers analyzers by unique `name` and exposes `names()`, `get(name)`, and `runSelected(names, context)`.
- Adding a new `include` section means implementing one pure `DeckAnalyzer` file + unit test and registering it in the default registry — zero edits to existing analyzers.
- `get_deck` loads only the external data required by the requested analyzers (`requires`), runs them, and attaches each result under its analyzer name.

### 4.2 Versioned card features (ADR 0027 — no scattered regexes)

Per `docs/architecture/conventions.md` (`pnpm regex-count`, ADR 0027), all oracle-text pattern matching lives in `src/modules/catalog/cards/domain/features/recognizers/` with real-card fixture tests. We bump `FEATURES_VERSION` from `11` to `12` and add five focused recognizers:

| New `CardFeatureFields` key | Type / values                                                                                                                                                                                             | Used by                                              |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `feelBadCategories`         | `readonly FeelBadCategory[]` (`"mass_land_destruction" \| "mass_artifact_destruction" \| "theft" \| "extra_turns" \| "stax_taxes" \| "slow_turn"`)                                                        | `#1 salt`, `#7 table_notes`                          |
| `cardAdvantage`             | `Readonly<{ category: CardAdvantageCategory \| null; isRepeatable: boolean; weight: 0 \| 0.5 \| 1 }>` (`"true_draw" \| "filtering" \| "recursion" \| "theft" \| "may_draw"`)                              | `#5 card_advantage`, `#12 function search`           |
| `combatProfile`             | `Readonly<{ evasion: readonly EvasionKind[]; grantsHaste: boolean; protection: readonly ProtectionKind[]; grantsShroud: boolean; isEquipment: boolean }>`                                                 | `#6 combat`, `#8 rules_notes`, `#12 function search` |
| `rulesAnnotations`          | `readonly RulesAnnotationKind[]` (`"spell_only_cost_reducer" \| "token_copy_maker" \| "strictly_less_mv_target" \| "same_player_swap" \| "exile_after_recursion" \| "shroud_blocks_equip"`)               | `#8 rules_notes`                                     |
| `artifactProfile`           | `Readonly<{ isSacFodder: boolean; isTokenMaker: boolean; hasLtbValue: boolean; scalesWithCount: boolean; scalesWithManaValue: boolean; revealUntilKind: "artifact" \| "creature" \| "nonland" \| null }>` | `#4 mv_profile`, `#12 function search`               |

### 4.3 Feature-by-feature domain & token specifications

1. **Salt scores (`#1`):**
   - Server extracts `salt` (0–4) from `https://json.edhrec.com/pages/cards/<slug>.json` and caches per card for **7 days** (`SALT_CARD_TTL_MS = 7 * 24 * 60 * 60 * 1000`); Top 100 salt list cached for **24 h**.
   - `get_cards` (`detail: "compact" | "full"`): includes `salt` (and honors `fields`).
   - `get_deck` (`include: ["salt"]`): default response is compact — one-line `summary` (average, top-5 names with scores, feel-bad category counts) plus `top100Matches` and `top100Threshold`. Per-card salt is requested via `fields: ["name", "salt"]`.
   - `edit_deck` preview: reports `saltDelta` (before/after avg + per-add/cut salt only for cards with quantity changes).
   - Errors name both card and source: `EDHREC salt lookup failed for "<cardName>": <reason>`.

2. **Rules text & rulings in previews (`#2`):**
   - `edit_deck` (`save: false`) accepts:
     - `textFor: z.enum(["added", "all", "none"]).default("added")` (plus backward-compatible `includeText?: boolean` alias),
     - `knownCards: z.array(z.string()).optional()` (skips rules text for cards already seen in session, emitting `"(text unchanged)"`),
     - `rulings: z.boolean().default(false)` (only fetches up to 2 key Scryfall rulings for added cards when `true`, cached 24 h).

3. **Budget & buy-list deltas (`#3`):**
   - `DeckPlan` adds optional `maxCardPriceCents?: Cents | null`.
   - `get_cards` and `get_deck` explicitly expose `ownedGame`, `ownedReal`, and (on `get_deck`) `ownershipSource: "game_and_real" | "game_only"` matching `deck.usesRealCards`.
   - Every `edit_deck` preview reports only the compact **buy-list delta**: `{ summary: "+3 cards, +$2.54, total 27 / $183", cardsDelta, costDeltaCents, totalCards, totalCostCents, overPriceCap? }`.
   - `get_deck` (`include: ["buylist"]`): unowned cards sorted by cheapest printing price descending, capped (default 15, `next` cursor), total in `Cents`, plus ready-to-pass `wishlistPayload`.
   - `manage_wishlist`: add optional `deckId` support on `action: "add"` (or `action: "add_from_deck"`) to import a deck's buy-list in one call while keeping `get_deck` `readOnly: true`.

4. **Mana-value-aware analysis (`#4`, `include: ["mv_profile"]`, heuristic):**
   - Histogram by card type (`0-1`, `2-3`, `4-5`, `6-7`, `8+`) and fodder vs payoff counts returned as **numbers only**.
   - Analytic reveal-until hit rates for detected reveal-until cards (e.g. Audacious Reshapers, Polymorph): expected cards revealed (self-damage) `(N + 1) / (H + 1)`, `P(MV >= 5)` (rounded whole %), `P(land)` including artifact lands (rounded whole %).
   - Card names listed **only** for `scalingFlags` (count-vs-MV mismatch) and the **top 5** highest-MV recursion targets.

5. **Card-advantage classification (`#5`, `include: ["card_advantage"]`, heuristic):**
   - Buckets: `trueRepeatable`, `trueBurst`, `filtering` (excluded from draw target), `recursion`, `theft`, `mayDraw` (0.5 weight).
   - Default output returns **bucket counts**, effective total, and target (`profile.roleTargets.draw ?? 10`, citing 10–12 guides). Card names per bucket are returned only when explicitly requested (`includeNames: true`).

6. **Voltron & combat readiness (`#6`, `include: ["combat"]`, heuristic):**
   - Counts plus card names (short lists) for evasion (unblockable, trample, flying, protection, can't-block), haste, protection (hexproof, indestructible, rescue/recast lands like Command Beacon), and anti-synergy flags (e.g. Lightning Greaves shroud vs equipment).

7. **Table disclosure summary (`#7`, `include: ["table_notes"]`, heuristic):**
   - Ready-to-read-aloud pre-game disclosure capped at **<= 120 words**: bracket & Game Changers, every combo from `find_combos` (plus `profile.declaredCombos` for 3+ card combos), feel-bad cards (`#1`), and slow-turn cards.

8. **Rules-interaction annotations (`#8`, `include: ["rules_notes"]`, heuristic):**
   - Emits **one line per note**, and **only** when the deck actually contains the interacting cards: spell-only cost reducers vs colored activated abilities, token copies retaining MV & hitting graveyard, strictly-less-than-X targeting (Scrap Welder), same-player swap limits (Goblin Welder), encore/unearth exile, shroud vs equip.

9. **Primer & note freshness (`#9`):**
   - Run automatically after any saved `edit_deck` (`save: true` or `applyPreview`).
   - Default output returns **only** stale card names + section headings they appear in, and conflicting note/tag-vs-heading entries. Suggested primer patches are returned only when `includePatches: true`.

10. **Group probability in `draw_sample` (`#10`):**
    - Accepts `groups?: Record<string, string[]>` (up to 8 groups) and `conditions?: Array<{ label: string; groups: string[]; byTurn: number }>`.
    - **Tokens:** when `groups` is provided and `hands` is omitted, defaults `hands: 0` (no sample hands printed). Returns rounded whole-number percentages as one space-separated line per group (e.g. `"cheat engines: T1:18 T2:22 T3:27 T4:31 ..."`), plus one line per combined `AND` condition.

11. **Similar-commander research (`#11`):**
    - `edhrec_lookup` accepts `similarTo?: string` (plus optional `deckId` and `includeText?: boolean`, default `false`).
    - Finds commanders with overlapping rules text (`card_embeddings` cosine similarity, fallback to `leaderThemes` + `signals`) and matching/subset color identity.
    - Returns at most **15 cards** missing from the target deck with name, ownership (`ownedGame`/`ownedReal`), cheapest store `priceCents`, and rounded inclusion %. No rules text unless `includeText: true`.

12. **Owned-first suggestions by function (`#12`):**
    - `search_cards` adds `mode: "function"` with `presetFunction`: `"discard_loot_engine" | "artifact_ltb_value" | "mv_scaling_payoff" | "treasure_fodder_maker" | "evasion" | "haste"`.
    - Returns owned cards first, then store cards at or under `maxPriceCents` (defaulting to deck's `maxCardPriceCents`).
    - **Tokens:** defaults to name, mana cost, integer `priceCents`, and a generated one-line summary (< 20 words) from `CardFeatures`/oracle text. Full rules text only with `includeText: true` (honoring `knownCards`).

---

## 5. Invariants

1. **Zero default bloat:** Calling `get_deck` without new `include` entries produces no extra keys and stays under **2,500 tokens** on a 100-card Commander deck.
2. **Conditional fetch budget:** `get_deck` with matching `ifNoneMatch` returns `{ unchanged: true }` (**< 20 tokens**).
3. **Notes-only edit budget:** `edit_deck` changing only notes/headings on 75 cards returns **< 300 tokens** (no echoed quantities).
4. **Tool description budget:** Every registered MCP tool's `description` is **<= 120 words**; extended documentation lives in the `help` tool.
5. **Heuristic honesty:** Every heuristic analyzer output starts with `HEURISTIC_NOTE` (`"Heuristic — verify against oracle rules text."`).
6. **Table notes cap:** `table_notes` output stays **<= 120 words**.
7. **Open-closed registration:** Adding a new `DeckAnalyzer` requires zero edits to existing analyzers; duplicate analyzer names throw at registry creation time.
8. **No network in tests:** Every external gateway (`EdhrecSaltGateway`, `ScryfallRulingsGateway`) is injected behind a port; unit tests use in-memory fakes and zero network calls.
9. **Contextual errors:** External data failures always include both the card name (or resource name) and the data source (`"EDHREC"` or `"Scryfall"`).
10. **Integer money & rounded percents:** All prices, caps, and buy-list totals are integer `Cents` from `@/shared/kernel`; percentages are rounded to whole numbers.
11. **Single home for regexes (ADR 0027):** All new oracle-text regexes live in `catalog/cards/domain/features/recognizers/` with real-card fixture tests; `pnpm regex-count` does not increase outside recognizers.
12. **Read-only `get_deck`:** `get_deck include: ["buylist"]` never mutates the wishlist; exporting to the wishlist happens only through `manage_wishlist` (`scope: "wishlist:write"`).

---

## 6. Ports & External Data

In `src/modules/catalog/outside/application/ports.ts`:

```ts
export interface EdhrecSaltGateway {
  cardSalt(slug: string, cardName: string): Promise<Result<number | null, ExternalDataError>>;
  top100Salt(): Promise<Result<SaltTop100Snapshot, ExternalDataError>>;
}

export interface ScryfallRulingsGateway {
  rulingsForCard(
    scryfallId: string,
    cardName: string,
  ): Promise<Result<readonly ScryfallRuling[], ExternalDataError>>;
}

export type ExternalDataError = Readonly<{
  kind: "ExternalDataUnavailable";
  source: "EDHREC" | "Scryfall";
  subject: string; // card name or "Top 100 Salt"
  reason: string;
}>;
```

- **Caching policy:** Checked via injected `Clock`. Per-card EDHREC salt: **7-day TTL** (salt barely moves). EDHREC Top 100 salt list & Scryfall rulings: **24-hour TTL**. Stale/missing entries are fetched lazily (polite rate limiting per ADR 0007) and upserted into Postgres; optional `pnpm worker sync-salt` pre-warms Top 100 + active deck cards.
- **EDHREC card JSON parsing:** Minimal Zod schema extracts only `salt` (`container.json_dict.card.salt` or top-level `salt`) from the ~140 KB response and discards the rest.

---

## 7. Persistence

New tables in `src/modules/catalog/outside/infrastructure/schema.ts` (one Drizzle migration):

1. **`edhrec_card_salt`**
   - `oracle_id text primary key`
   - `slug text not null`
   - `salt double precision` (nullable; check `salt is null or (salt >= 0 and salt <= 4)`)
   - `fetched_at timestamptz not null`
2. **`edhrec_salt_top100`**
   - `rank smallint primary key` (`1..100`)
   - `card_name text not null`
   - `slug text not null`
   - `oracle_id text` (nullable if not matched in catalog)
   - `salt double precision not null`
   - `fetched_at timestamptz not null`
3. **`scryfall_card_rulings`**
   - `oracle_id text primary key`
   - `rulings_json jsonb not null` (`readonly { publishedAt: string; source: string; comment: string }[]`)
   - `fetched_at timestamptz not null`

No new tables in `decks`: `maxCardPriceCents` is stored inside the existing `decks.profile_json` (`DeckPlan`) JSONB column.

---

## 8. Phased Implementation Plan

| Phase                                                                                             | Scope                                                                                                                                                    | Key deliverables                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Phase 1: Token Budget Infrastructure, Salt, Previews & Budget (#1, #2, #3 + Token Rules 1–11)** | `catalog/outside`, `catalog/cards` (feel-bad recognizer), `decks/analysis` (registry + `salt` + `buylist`), `decks/changes`, `wishlist`, `_llm-tools`    | Drizzle migration for 3 cache tables; `EdhrecSaltGateway` & `ScryfallRulingsGateway` + fakes; `DeckAnalyzer` registry; token-budget helpers (`fields` projection, `knownCards` dedupe, `ifNoneMatch`, diff-only `edit_deck`/`update_deck` with collapsed metadata edits, `_size` reporting, `help` tool + <= 120-word descriptions, `rules_lookup` batching); `get_cards` salt + game/real split; `get_deck` `salt` & `buylist`; `edit_deck` salt delta, `textFor`/`rulings`, compact buylist delta & `maxCardPriceCents`; `manage_wishlist` deck buylist import; Joven & Chandler 100-card fixture deck + token-budget tests. |
| **Phase 2: Pluggable Deck Analyzers (#4, #5, #6, #7, #8)**                                        | `catalog/cards` (card-advantage, combat, rules-annotations, artifact-profile recognizers, `FEATURES_VERSION` `11 -> 12`), `decks/analysis`, `_llm-tools` | `mv_profile`, `card_advantage`, `combat`, `table_notes` (<= 120 words), `rules_notes` (one line per note, interacting cards only); unit tests for every analyzer on the Joven & Chandler fixture deck.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Phase 3: Freshness, Draw Groups & Research (#9, #10, #11, #12)**                                | `decks/changes`, `decks/play`, `decks/scoring`, `_llm-tools`                                                                                             | Saved `edit_deck` primer/note freshness report (stale names + sections, opt-in patches); `draw_sample` named `groups` & `AND` conditions (`hands: 0` default, space-separated lines); `edhrec_lookup similarTo` (capped at 15, no text by default); `search_cards mode: "function"` with 6 preset functions (owned-first, < 20-word summaries, `includeText`/`knownCards`).                                                                                                                                                                                                                                                    |

---

## 9. Patterns applied

- **Ports & Adapters + Dependency Injection:** External HTTP calls (`EdhrecSaltGateway`, `ScryfallRulingsGateway`) live strictly in `catalog/outside/infrastructure/`; tests inject in-memory fakes.
- **Open-Closed Registry:** `AnalyzerRegistry` in `decks/analysis/domain/` decouples `get_deck` from individual analyzer implementations.
- **Versioned Derived Features (ADR 0027):** All oracle-text classification stays in `catalog/cards/domain/features/recognizers/`.
- **Thin Adapters (ADR 0026):** MCP bindings in `src/app/_llm-tools/bindings/` validate Zod inputs, call capabilities, and format via compact presenters.
- **Explicit `Result<T, E>` & Branded `Cents`:** No thrown expected errors, no float dollars.

---

## 10. Test plan

- **Fixture deck (`src/modules/decks/analysis/testing/joven-chandler-fixture.ts`):** A realistic 100-card Joven and Chandler mono-red artifact Commander deck containing:
  - High-salt & feel-bad cards (Blood Moon, Sensei's Divining Top, Vandalblast),
  - Reveal-until effects (Audacious Reshapers) + artifact lands + high-MV payoffs (Spine of Ish Sah, Portal to Phyrexia, Wurmcoil Engine),
  - Card advantage across all buckets (Trading Post, War Room, Dreamstone Hedron, Faithless Looting, Goblin Welder, Daretti, Scrap Savant),
  - Combat/voltron & anti-synergy cards (Lightning Greaves, Swiftfoot Boots, Whispersilk Cloak, Command Beacon),
  - Rules-interaction cards (Ruby Medallion, Scrap Welder, Goblin Welder, Feldon of the Third Path, Slobad / unearth / encore),
  - Owned game copies, owned real copies, and unowned buy-list cards (including one over a \$20 cap).
- **Automated Token Budget tests (hard fail if exceeded):**
  - Notes-only `edit_deck` on 75 cards: `approxTokens < 300`.
  - Unchanged `get_deck` with `ifNoneMatch`: `approxTokens < 20`.
  - Default `get_deck` on the 100-card fixture deck: `approxTokens < 2500`.
  - Every MCP tool description in `registry.ts`: `wordCount <= 120`.
  - `table_notes` output: `wordCount <= 120`.
- **Unit tests:**
  - Every `DeckAnalyzer` (`salt`, `buylist`, `mv_profile`, `card_advantage`, `combat`, `table_notes`, `rules_notes`) against the fixture deck with zero network.
  - Heuristic-note assertion covering every heuristic analyzer.
  - Recognizer fixture tests for all 5 new card-feature recognizers + `FEATURES_VERSION` bump test.
  - `edit_deck` preview tests (salt delta, `textFor`, `knownCards` dedupe, `rulings`, buylist delta, price-cap flag, collapsed metadata edits) and saved freshness tests.
  - `draw_sample` group odds (`hands: 0` default, space-separated lines, `AND` conditions) with seeded `Rng`.
  - `edhrec_lookup similarTo` and `search_cards mode: "function"` tests with fakes.
- **Verification gate:** `direnv exec . pnpm check` must pass at the end of each phase.

---

## 11. Open questions for review

1. **Three-card combos in `table_notes` (#7):** Read `find_combos` + `profile.declaredCombos` first (leaving 3-card Spellbook sync as an optional follow-up), or extend the Commander Spellbook sync in Phase 2?
2. **Approval:** Ready to mark this doc **Approved** and begin **Phase 1**?
