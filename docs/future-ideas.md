# Future ideas

Things we may change or add later: requests that were deferred, limits we know about, and
improvements noticed along the way. Nothing here is scheduled. When one is picked up, it gets a
design doc (or joins a phase's design) and is removed from this list.

## Pack opening

- **Special pack rules that MTGJSON's recipes can't express.** (Requested 2026-09-27.)
  Example: **Reality Fracture** play boosters reportedly guarantee _matching Echoverse pairs_.
  MTGJSON describes a pack as independent draws from weighted sheets (plus fixed sheets and
  color balance), so "these two slots must hold a matching pair" can't be written in its format.
  - **Status (2026-09-30): handled by the data.** MTGJSON's FRA Play Booster recipe has 232
    variants, each with a fixed two-card sheet holding one matched pair (`pairChandra`) and a
    third-card sheet without that pair (`thirdNotChandra`). The engine opens these correctly,
    and `check-packs` passes. The fix needed was rule 3b in design doc 05 (no repeats between
    slots of one rarity), which FRA's common-or-uncommon slot exposed.
  - **If the data can't express it:** add a small, per-set "booster rule" step after
    `generatePack` (e.g. `pairEchoverse(pack, rng)`), chosen from a table keyed by set and
    booster type (the same Strategy table idea as the sheet drawers). Each rule gets its own
    statistical test, and `check-packs` checks it on real data.
  - Other rules to look for in the same pass: guaranteed "one of each" slots, serialized-card
    odds printed on the box, and Jumpstart theme packs (MTGJSON uses fixed sheets for these).
  - **Survey (2026-11-10, task 60): no enabled set needs one.** `check-packs 300` passes on
    all 530 recipes (159,000 packs). Jumpstart (JMP, J22, J25) is 121 fixed 20-card lists over
    46 themes, equally likely, each with a rare or mythic, and every J25 list holds an
    anime-art card (#30–80), as Wizards describes. The set Jumpstart packs (DMU, BRO, ONE,
    MOM) are a fixed theme list plus a random rare of its color. Serialized cards are on the
    collector sheets of the 11 enabled sets that have them (0.007% to 1.5% of packs). Sets with
    serialized cards but no recipe (LTR, MH3, RVR, ACR, INR) aren't enabled. Revisit this when
    a new set is enabled and `check-packs` or its box odds disagree.
- **Spoiler-proof reveals:** fetch each pack's cards only when it's torn open, so they aren't in
  the page source beforehand.
- **Real sound effects** (CC0 files) to replace the generated ones. The volume slider is done.

## Catalog and images

- ~~Real product photos~~ **Done (design doc 13):** Wizards' official photos and key art from
  Wizards Play Network, with generated art as the fallback. Commander decks' box photos, which WPN
  doesn't label, are assigned one by one on Admin → Photos. Still open: products WPN doesn't list
  (tins, Commander kits, welcome decks).
- **`POST /cards/collection` fallback** for printings missing from Scryfall's bulk file (not
  needed so far: the bulk file covered every English paper printing).

## Collection and store

- **Serialized cards as individual copies in the game collection.** The real collection tracks each
  copy's number (ADR 0011's option (b)); cards owned in the game are still ordinary stacks.
- ~~**Wishlist**~~ **Done (design doc 26).** Sharing it (doc 51) and price alerts outside
  the app ([notifications.md](modules/notifications.md)) are done too. Wishing for a deck's
  missing cards is done (task 71: "Wish for them all" on Cards to get, "Wish for what it's
  short" on a deck).

## Decks

- ~~**Sharing decks** and **"cards to get"**~~ **Done (design doc 21)**, with one-click copying
  (doc 48), public links (doc 47) and comment replies.
- ~~**A maybeboard**~~ **Done (design doc 32)**, with Cards to cut and `rank_cuts`. Still open:
  tuning the cut weights against real decks (see "Weights fitted for cuts" below).

## Trades

- **E-mail notifications.** Trades and wishlist alerts go to a player's own webhook (ntfy, Discord,
  Slack); e-mail isn't set up.

## Players and economy

- **Config error messages** could suggest `direnv reload` when a variable is missing (declined
  for now).

## Deck building (out of scope for design doc 14, 2026-09-30)

- ~~**Suggestions** and **price-based recommendations**~~ **Done (design doc 20):** cards for the
  deck's themes and short roles, cards like a selected one, and a list within a budget. Cards to
  cut are done too (design doc 32). So are swaps ("cut X, add Y" in one step) and
  EDHREC data from other players' decks.
- ~~**Automatic tags**~~ **Done (design doc 19)**, with counts against targets, a draw simulator,
  and problems checked in the browser. The `otag:` search keyword is done too.
- ~~**"I have a real copy" per deck line**~~ **Done (design doc 16):** the real collection,
  decks that count real cards, and a proxy option to leave out cards you own for real.

## Real collection (out of scope for design doc 16, 2026-10-01)

- **Undo last import:** keep each import's changes so the newest one can be reversed in one
  click. Re-importing the right file does the same job until then.

## Drafts (out of scope for design doc 17, 2026-10-01)

- **More from 17Lands (doc 77):** a scheduled sync once a dump's size is known; "average taken at"
  from the draft data dumps, which come out a week earlier.
- **Pairings, match results and prizes** after the draft.

## Deck advice and card features (noticed during the refactor, 2026-11-20)

- **Weights fitted for cuts.** Design doc 76 step 4: the guard rail shipped (a card the deck is
  short of never ranks above one it isn't); `scripts/dev/fit-cut-weights.ts` fits cut weights on
  precon cards × EDHREC inclusion once EDHREC data is synced, and they ship only if they beat the
  suggestion weights on unseen precons. First run (2026-11-30, 4 precons with data): no gain,
  so only the guard rail shipped.
- **A "French vanilla" recognizer** (creatures whose only abilities are keywords) was dropped from
  P14 until a feature needs it, for example the drafter treating them as simple bodies.
