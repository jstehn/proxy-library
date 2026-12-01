# Design: limited ratings, Sealed and Cube

- **Phase:** 77
- **Status:** Approved 2026-12-01 with the four recommendations in §10 (Tududi project 5); built
  (steps 2-4), rules in [drafts.md](../modules/drafts.md) 1, 2, 10, 15-17 and
  [catalog.md](../modules/catalog.md) 18
- **Related ADRs:** 0007 (external data behind an ACL), 0008 (injected randomness), 0025 (a bulk
  third-party sync, the pattern copied here), new ADR 0032 (17Lands public data)
- **Lesson:** yes (streaming a big file: Node streams, gunzip, `for await` over lines, parsing CSV
  without loading it all)
- **Module page:** [drafts.md](../modules/drafts.md) (rules 2, 3, 10, 12 change; new rules for
  Sealed and Cube), [catalog.md](../modules/catalog.md) (new synced table)

## 1. Purpose & scope

Three upgrades to live drafts:

1. **Bots and auto-pick draft like people do.** For sets with 17Lands data, a card's strength
   comes from how often decks that drew it won, instead of from its rarity and price.
2. **Sealed.** Every player opens six packs at once and builds a 40-card deck from them. There's
   no passing.
3. **Cube.** The packs are dealt from a card list (one of the host's decks) instead of opened
   from boosters.

**Out of scope:**

- Pairings and match results after the draft: still in `future-ideas.md`.
- Rochester and Winston drafts.
- Ratings for the Commander deck tools: those have EDHREC.
- Calling 17Lands' site API: their usage guidelines ask people not to scrape it (§4).

## 2. Ubiquitous language

| Term               | Meaning in this codebase                                                                                         |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- |
| **Limited rating** | One card's 17Lands numbers in one set: games in hand and win rate when drawn (GIH WR). Table `limited_ratings`.  |
| **GIH WR**         | "Games in hand win rate": of the games where the card was in the opening hand or drawn, the share that were won. |
| **Draft style**    | A row of `DRAFT_STYLES`: `booster` (today), `sealed`, `cube`.                                                    |
| **Cube list**      | The cards a cube draft deals packs from: a snapshot of one deck's main board, taken when the lobby is created.   |
| **Sealed pool**    | The cards from one player's six packs. Today's draft "pool" with no picking.                                     |

## 3. 17Lands data: what we may use, and how

What their pages say (read 2026-11-30):

- **Public datasets** (`/public_datasets`) are CC BY 4.0: gzipped CSVs per set and format.
  - **Game data:** one row per game; for each card, columns for copies in the deck, in the
    opening hand, and drawn; plus whether the game was won.
  - **Draft data:** one row per pick.
  - Game data comes out about 3 weeks into a set and covers Arena sets only.
- **Usage guidelines:**
  - They discourage automated scraping of the site API (`card_ratings/data`) and encourage the
    data dumps instead.
  - A tool built on their data must say so visibly at the top level, with a link (not in a
    footnote or a tooltip), and must not imply that 17Lands endorses it.
  - A 12-day embargo applies to new sets; the dumps arrive later than that anyway.

**So:** a worker command downloads one set's **game data dump** (PremierDraft) and computes GIH WR
and games-in-hand per card. It keeps only those numbers (a few hundred rows a set) and then
deletes the file. The file is large: probably hundreds of MB per set, to be measured on the first
run. The command streams it through gunzip and a line reader rather than holding it in memory.
The command never runs during tests; they parse a recorded excerpt of a few rows (ADR 0007).

## 4. Domain model

```ts
// catalog: a synced source, like EDHREC and Commander Spellbook
type LimitedRating = Readonly<{
  setCode: SetCode;            // the draft set (17Lands' expansion code, mapped to ours)
  oracleId: OracleId;          // matched by card name inside that set
  gamesInHand: number;
  winRateInHand: number;       // GIH WR, 0..1
}>;

// drafts/domain/auto-pick.ts: facts gain one optional field
type DraftCardFacts = ... & Readonly<{
  /** How far the card's GIH WR sits from its set's average, in standard deviations; null without data. */
  limitedScore: number | null;
}>;

// drafts/domain/style.ts
type DraftStyleName = "booster" | "sealed" | "cube";
type DraftStyle = Readonly<{
  packsPerPlayer: number;            // booster 3, sealed 6, cube 3
  cardsPerPack: number | null;       // null: the booster decides; cube 15
  drafted: boolean;                  // false for sealed: every card goes straight to its opener's pool
  passDirection(round: number): PassDirection;
}>;

// drafts/domain/draft.ts
type Draft = ... & Readonly<{
  setCode: SetCode | null;           // null for a cube
  cube: Readonly<{ deckId: DeckId; name: string; printings: readonly PrintingId[] }> | null;
}>;
```

**Card strength with ratings** (`cardStrength`, still pure):

- With a `limitedScore` from at least 500 games in hand: `strength = clamp(1.8 + 0.8 × score, 0, 4)`.
  The set's average card lands between an uncommon and a rare on today's scale; two standard
  deviations above it, a bomb, scores 3.4.
- Without one (older sets, cards too rare to have 500 games, a set not synced yet): today's rarity
  and price hint, unchanged.
- The query computes `limitedScore` per set (mean and spread over cards with 500+ games), so the
  domain gets a ready number.
- **Cube:** a card's rating comes from the set it was most played in (most games in hand); rarity
  means nothing in a cube, so without a rating the price hint is used alone.

## 5. Invariants

1. **Same pack, same pool, same pick:** auto-pick stays deterministic. Ratings are read once per
   change, with the rest of the facts.
2. **No ratings still works:** an empty `limited_ratings` table gives today's picks exactly. The
   existing auto-pick tests keep passing unchanged.
3. **Attribution shows whenever ratings were used:** the draft page shows "Bot and auto-pick card
   ratings from 17Lands" with a link, at the top of the table, when the set has ratings.
4. **Sealed:**
   - Every card of a seat's six packs goes to that seat's pool and collection, in the start
     transaction.
   - The draft goes from `lobby` straight to `finished` and makes the decks (rule 12 as it is).
   - Basics are dealt as in rule 6.
5. **Sealed fee:** six packs at store price (rule 2 with `packsPerPlayer` from the style, no longer
   a fixed 3).
6. **Cube list:**
   - The list is snapshotted when the lobby is created; editing the deck later doesn't change the
     draft.
   - It needs at least 45 cards per seat; checked when a seat joins and at start (`CubeTooSmall`).
   - Packs are dealt with an injected `Rng`: each seat gets 3 packs of 15 cards, without
     replacement.
7. **Cube cards and the collection:** see decision 1. With the recommended option, a cube's picks
   don't go into collections, and the cube draft charges no fee.
8. **No basics in a cube's packs:** basic lands in the list are left out. Players get basics for
   their deck from rule 17 (top up for free), as in any limited deck.

## 6. Use cases

| Use case                                 | Actor      | Change                                                                                           | Errors (new)                   |
| ---------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------ | ------------------------------ |
| `pnpm worker sync-limited-ratings <SET>` | operator   | Downloads one set's dump, upserts `limited_ratings` for that set; prints matched/unmatched names | gateway errors as `{ kind }`   |
| `createDraft`                            | any player | Takes `style`; sealed uses a booster as today; cube takes `deckId` (one of the host's decks)     | `CubeTooSmall`, `DeckNotFound` |
| `joinDraft` / `startDraft`               | as today   | Sealed start opens 6 packs per seat and finishes; cube start deals from the snapshot             | `CubeTooSmall`                 |

All of it runs in the existing transactions; no new use case needs its own.

## 7. Ports

```ts
// catalog/infrastructure: the ACL
interface SeventeenLandsGateway {
  /** Streams one set's game-data dump and returns per-card GIH totals by 17Lands card name. */
  gameInHandTotals(expansion: string): Promise<Result<CardTotals[], GatewayError>>;
}
// drafts: DraftCatalog.cardFacts(printingIds, setCode | null) also returns limitedScore
```

## 8. Persistence

- **New `limited_ratings`** (catalog):
  - Columns: `set_code`, `oracle_id`, `games_in_hand`, `win_rate_in_hand numeric`, `synced_at`.
  - Primary key `(set_code, oracle_id)`.
- **`drafts`:**
  - `style` already exists; its check widens to `booster | sealed | cube`.
  - `set_code` becomes nullable, with a check that only a cube has none.
  - New `cube jsonb` column: the snapshot (`deckId`, `name`, printing ids).
- **`draft_seats.pack_source`:** unchanged (`entryFee`). For a free cube the fee is 0, which the
  existing `>= 0` check already allows.

## 9. Steps (one Tududi task each)

| Step | What                                                                                                | Task |
| ---- | --------------------------------------------------------------------------------------------------- | ---- |
| 1    | This doc, ADR 0032, review gate                                                                     | 170  |
| 2    | `limited_ratings`, gateway + recorded fixture, worker command; `cardStrength` reads it; attribution | 171  |
| 3    | Sealed style: 6 packs, start finishes the draft; lobby picks the style; fee from the style          | 172  |
| 4    | Cube style: deck snapshot, dealing with `Rng`, nullable set, lobby UI to pick a deck                | 173  |

**Built notes:**

- Step 2 first real run (2026-11-30, BLB PremierDraft, into a scratch copy of the dev database): about 30 s for the download and parse; 276 cards saved, none unmatched, 270 over the 500-game threshold; set mean GIH WR 55.3%, standard deviation 3.6 points. The top of the list (Season of Loss, Dreamdew Entrancer, Valley Questcaller) matches 17Lands' own card ratings page.
- Step 3 also widened the database's seat check to 1-8.
- Step 4 stores a cube table's name in `cube.name`.
- A cube clamps the host's seat count to what the list holds, rather than refusing it.

The order puts the riskiest outside dependency first. Sealed is the smallest change to the draft
aggregate and comes before Cube, which changes where packs come from.

## 10. Decisions for the review

1. **What does a cube draft do with the cards?** The other modes buy packs and keep picks. A cube
   list is the host's own deck, so "keep what you pick" would copy the host's cards for free.
   - **a (recommended): a free practice draft.** No fee, picks don't enter collections, and each
     player gets a draft deck as today.
     - This is a proxy library: the deck shows what to print.
     - Owned-cards views show what's missing, as for any deck (decks share cards).
   - **b: paid.** Each seat pays 45 × the cube's average store price and keeps its picks, like a
     booster draft.
     - One expensive card makes every seat pay for it.
   - **c: both,** as a lobby choice.
2. **Sealed with one player?** Today a draft needs 2 seats. A one-player Sealed is "open six packs
   and get a suggested deck", which the store can't do now.
   - **Recommended: allow one seat for Sealed only.**
3. **Syncing ratings:**
   - **Recommended:** a manual command per set (`sync-limited-ratings MKM`), run when you want
     to draft that set. Each run downloads one large file.
   - **Alternative:** a scheduled job for every draftable set with a dump. That means many large
     downloads, so it's worth doing only once the first run's size is known.
4. **Which data:**
   - **Recommended: GIH WR** from game data. It measures quality, which is what the bot needs.
   - **Alternative: "average taken at"** from draft data, which imitates how people actually
     pick and comes out a week earlier. Either can be added later; the column names leave room.
