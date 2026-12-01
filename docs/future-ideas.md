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
- **Animated foil effects** beyond the still sheen: Phase 8 adds the animated shimmer on reveal.
  A later pass could show different foil treatments (surge, galaxy, fracture foil) differently,
  using the printing's promo types.

- **Spoiler-proof reveals:** fetch each pack's cards only when it's torn open, so they aren't in
  the page source beforehand.
- **Real sound effects** (CC0 files) to replace the generated ones, and a volume slider.

## Catalog and images

- ~~Real product photos~~ **Done (design doc 13):** Wizards' official photos and key art from
  Wizards Play Network, with generated art as the fallback. Still open: **photos for Commander
  decks one by one** (WPN's per-deck box photos aren't labeled; an admin can assign them), and
  products WPN doesn't list (tins, Commander kits, welcome decks).
- **Image cache warming**: fetch a set's small images in the background after it's enabled,
  politely rate-limited, so the first visit to a set page isn't slow.
- **In-flight image de-duplication**: if two people ask for the same uncached image at once,
  fetch it once.
- **`POST /cards/collection` fallback** for printings missing from Scryfall's bulk file (not
  needed so far: the bulk file covered every English paper printing).

## Collection and store

- **Serialized cards as individual copies** with their own serial number ("#127/500"), as ADR
  0011's option (b). Today they're ordinary stacks.
- **Bulk selling:** "sell everything above 4 copies" or "sell all commons under $0.10", with a
  preview of the payout.
- ~~**Wishlist**~~ **Done (design doc 26).** Still open: price alerts outside the app (e-mail
  isn't set up) and sharing a wishlist with the playgroup for trades. Wishing for a deck's
  missing cards is done (task 71: "Wish for them all" on Cards to get, "Wish for what it's
  short" on a deck).

## Decks

- **More formats** (brawl, oathbreaker, historic…), and partner and background checks for Commander.
- ~~**Sharing decks** and **"cards to get"**~~ **Done (design doc 21).** Still open: copying a
  shared deck into your own in one click (pasting its list does it today), and comment replies.
- **Strict ownership as an option:** a copy used by one deck can't be used by another.
- ~~**A maybeboard**~~ **Done (design doc 32)**, with Cards to cut and `rank_cuts`. Still open:
  tuning the cut weights against real decks (task 57's harness), and "wish for the maybeboard".
- **Two-card combos in the bracket estimate** (deferred 2026-11-10, design doc 31): import
  Commander Spellbook's combo data in the worker (a new external source, its own ADR), so the
  estimate can say "Thassa's Oracle + Demonic Consultation → bracket 4" and check that bracket
  3 combos only come online late.

## Trades

- **A client-side trade builder** (no page load per "+ add"). The draft race it would have fixed
  is fixed already (design doc 10, section 13).
- **Trade expiry** after N days, and a cap on open proposals per player (lesson 10's exercises).
- **Notifications** beyond the badge (e-mail isn't set up; a feed item comes with Phase 11).

## Players and economy

- **Authentik for SSO and OAuth2/OIDC.** Replace or complement built-in sign-in and the public-only
  OAuth connector flow (`/api/oauth/register` only issues public clients with
  `token_endpoint_auth_method: "none"` and no `client_secret`) with Authentik. Motivation:
  connecting a Google OAuth client (`jack.stehn@protonmail.com` → `jack` on production) failed with
  _"The Google redirect URL was rejected by the server. Enter your OAuth client ID and client
  secret to connect."_
- **Public player profiles**: history, total spent, self-funded amounts. The ledger already
  records everything needed.
- **Config error messages** could suggest `direnv reload` when a variable is missing (declined
  for now).

## Testing

- **Remote test suite** (`pnpm test:remote`, never run by default): a handful of checks against
  the real MTGJSON and Scryfall endpoints, to notice when their formats change. Automated tests
  stay offline (recorded fixtures, local image responses).

## Deck building (out of scope for design doc 14, 2026-09-30)

- ~~**Suggestions** and **price-based recommendations**~~ **Done (design doc 20):** cards for the
  deck's themes and short roles, cards like a selected one, and a list within a budget. Cards to
  cut are done too (design doc 32). Still open: **swaps** ("cut X, add Y" in one step), and data
  from other players' decks (EDHREC) if local heuristics fall short.
- ~~**Automatic tags**~~ **Done (design doc 19)**, with counts against targets, a draw simulator,
  and problems checked in the browser. Still open: an **`otag:` search keyword** (needs the tag
  rules in SQL, or tags stored per printing).
- ~~**Sharing decks** and deck comments~~ **Done for signed-in players (design doc 21).** Still
  open: a public link that works without an account.
- ~~**"I have a real copy" per deck line**~~ **Done (design doc 16):** the real collection,
  decks that count real cards, and a proxy option to leave out cards you own for real.

## Real collection (out of scope for design doc 16, 2026-10-01)

- **Undo last import:** keep each import's changes so the newest one can be reversed in one
  click. Re-importing the right file does the same job until then.
- **Real booster contents:** a real product's boosters aren't modelled (design doc 16, section 15).
  You paste what you pulled into the import page instead.

## Drafts (out of scope for design doc 17, 2026-10-01)

- **Bring your own packs:** join with three unopened packs from your inventory instead of paying
  the fee. A seat's `packSource` already has room for `{ kind: "ownPacks"; itemIds }`; the
  inventory would need a "reserved" state so committed packs can't be opened elsewhere.
- **Other draft styles:** Rochester, Winston. Each is a new row in `DRAFT_STYLES` plus whatever it
  moves differently (Sealed and cube are done, doc 77).
- **More from 17Lands (doc 77):** a scheduled sync once a dump's size is known; "average taken at"
  from the draft data dumps, which come out a week earlier.
- **Bots for everyone** (admins have them for testing since 2026-10-02): would need an answer to
  "who pays for a bot's packs?" that doesn't make drafting rares cheap.
- **Pairings, match results and prizes** after the draft.
- **A shrinking pick timer** (fewer seconds as the pack empties, like MTGO) and host-set grace.
- **Kick a player from a lobby** (with a refund).
- **A pick-by-pick replay** of a finished draft: every pick, pack and seed is already stored.
- **Limited ratings** (a ratings table per set) to replace rarity and price in `cardStrength`.

## Deck advice and card features (noticed during the refactor, 2026-11-20)

- **Weights fitted for cuts.** P27 made one scorer (`rateCard`) serve suggestions, cuts and
  draft-a-deck with one table fitted by `scripts/dev/fit-rating-weights.ts`. The fitted weight for
  "fills a role the deck needs" is small, so a ramp spell (Rampant Growth) can be offered as a cut
  while the deck is short of ramp; the "would leave a gap" reason still shows. Option: fit a
  second set of weights on cut data (what players actually cut) and pass it to `rateCard` as a
  preset.
- **The builder's 0–100 rating badge.** The MCP tools no longer show scores or ranks (owner,
  2026-11-19: they're idea generators, not authorities), but `suggestions-panel.tsx` still shows a
  rating. Option: show the top reasons in words instead, like the tools.
- **Similarity in words.** P27 dropped `similarityPct` from tool output. If "how alike" is useful,
  say it in words ("same role and mana value") rather than a percentage.
- **Reminder text in the tap-mana recognizer.** It reads printed text including reminder text, so a
  card that makes Powerstone tokens counts as a mana source (kept in P11 to match old behaviour).
  Fixing it is a recognizer change plus a `FEATURES_VERSION` bump and a backfill.
- **A "French vanilla" recognizer** (creatures whose only abilities are keywords) was dropped from
  P14 until a feature needs it, for example the drafter treating them as simple bodies.
- **Unused tables.** `goldfish_sessions`, `card_packages` and `card_package_entries` stayed when P24
  removed their features. A migration can drop them once the owner is sure the features won't
  return.
- **Role targets for 60-card decks from real decklists.** P36 found published 60-card numbers only
  for removal (4–8) and lands; ramp, draw and sweepers have no good source (most figures are
  Commander). Option: compute medians per format and archetype from tournament decklists (MTGJSON's
  deck files, or recorded event lists), using the app's own role tags, and set `FORMAT_RULES` from
  them, still as guides.
