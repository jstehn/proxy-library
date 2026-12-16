# Drafts

Live booster drafts between players, with an optional pick timer, bots to fill seats, and Conspiracy
cards that change how a draft works; also Sealed, cube (doc 77), Rochester and Winston drafts, and a
replay of every finished draft. Code: `src/modules/drafts/`; the 40-card `limited`
deck rules are in `decks-core.md` (rule 10). Checked against `refactor/main` (2026-11-20) by the
tests named in brackets; rules 1, 2, 8, 9, 11 and 18-21 against `main` on 2026-12-15 (Project #43).

## The table

1. **At most one seat in an unfinished draft per player.** A draft takes 2 to 8 players (Sealed 1 to
   8, Winston exactly 2); only the host starts or cancels; the host picks a format (`DRAFT_STYLES`:
   booster draft, Sealed, cube, Rochester, Winston), a booster or a cube deck, a seat count, a timer of
   30-300 seconds or off (default 90; Sealed has none), whether it shrinks (rule 8) and the grace
   budget (rule 9). (doc 17 §4 rules 1 and 3, §14.2-3, doc 77; `drafts.test.ts`, `draft.test.ts`)
2. **Every seat pays the entry fee:** the style's packs at store price (3 for a draft, 6 for Sealed;
   see `economy.md` rule 6); a cube draft is free, and so is a seat that brings its own packs (rule 20).
   Leaving a lobby refunds that seat, the host leaving refunds everyone, and the host may kick another
   player from the lobby, which refunds them too (a bot is removed instead, and the host can't kick
   themselves). Once the draft starts there are no refunds. (doc 17 §4 rule 2, doc 77;
   `drafts.test.ts`)
3. **At start seats are renumbered 0..n-1 in join order** and each seat gets its packs, opened with
   fresh seeds. Passing is left in rounds 1 and 3 and right in round 2 (with two players, the same
   seat). (doc 17 §4 rules 4 and 6; `draft.test.ts`)

## Picking

4. **Every card is picked exactly once,** and a seat picks only from the front of its own queue; a pick
   names the pack and slot, so a double click or an old tab gets `StalePick`. A pack with cards left goes
   to the back of the next seat's queue; a round ends when its packs are empty; empty packs are skipped.
   (doc 17 §4 rules 5-7; `draft.test.ts`)
5. **Each pick puts the card into the picker's collection in the same transaction** (source `draft`), so
   an abandoned draft still leaves everyone what they picked. (doc 17 §4 rule 8; `drafts.test.ts`)
6. **Basic lands are not drafted:** they are taken out of the packs and dealt to the people at the
   table, shared out to within one, the spares at random. (doc 17 §4 rule 15; `basics.test.ts`)
7. **Only the seat itself sees its current pack;** others see counts and whether a seat is away, never
   another seat's cards until the draft is finished. Every change bumps `version` and notifies browsers
   only if the transaction commits. (doc 17 §4 rules 13-14, ADR 0018)

## Timers and auto-picks

8. **With the timer on, a seat's deadline is the pick time after a pack reaches the front of its queue;**
   a seat with no pack has none; off means no deadlines and no automatic picks (the host can pick for
   an away seat). With the **shrinking timer** (off by default) the pick time falls with the cards left
   in the pack: the host's seconds x cards left / 15, at least 10 seconds and never more than the
   host's number. (doc 17 §4 rule 9; `pickSecondsFor`, `timers.test.ts`)
9. **A seat with no heartbeat for 40 seconds is away.** At its deadline an away seat gets up to
   2 minutes of grace at a time, until it has used the draft's grace budget: 5 minutes by default, set by
   the host from 0 (no grace) to 30 minutes. After that (or if present but not picking) the server
   auto-picks. (doc 17 §4 rule 10, §14.3; `timers.test.ts`, `AWAY_AFTER_SECONDS`)
10. **Auto-pick is deterministic:** it ranks by the card's 17Lands GIH WR against its set when the set
    has ratings (500+ games in hand; a cube uses the set each card was most played in), else by rarity
    nudged by price (in a cube, price alone); basics are worth nothing. It commits
    to colours slowly (nothing for three picks, fully by pick 13), keeps a second colour open and penalises
    a third, wants creatures and a smooth curve, and a tie goes to the earliest slot; the same logic
    builds the suggested deck. (doc 17 §4 rule 11, §14.4; `auto-pick.test.ts`)
11. **Any host can fill seats with bots,** paying each one's entry fee (free in a cube draft), refunded if
    the bot is removed before the start. A bot picks the moment a pack reaches it, never has a deadline,
    is never away; its picks go to the host's collection (except in a cube draft, rule 16); bots get no
    deck and a draft with bots posts nothing to the feed. (doc 17 §4 rule 16, which had bots for admins
    only until 2026-12-13; `draft.test.ts`, `drafts.test.ts`)

## Finishing

12. **A finished draft gives each player a `limited` deck** of their whole pool (suggested 40-card main
    deck of the best 23 spells in two colours plus 17 basics by pips, the rest sideboard), unless they
    are at the 100-deck limit, and tells the feed. The deck shows the basic printing the player owns
    most of; missing basics are given for free but never past 30 of one basic land. (doc 17 §4 rules
    12 and 17, §14.5; `suggested-build.test.ts`, `basics.test.ts`, `drafts.test.ts`)
13. **Reload and rejoin work at any time;** nothing lives only in the browser. (doc 17 §14.6)

## Sealed and cube (doc 77)

15. **Sealed has no picking:** at start each seat opens six packs straight into its pool and collection,
    basics are dealt as in rule 6, and the draft finishes at once (rule 12 makes the decks).
    (`draft.test.ts`, `drafts.test.ts`, `drafts.int.test.ts`)
16. **A cube draft deals from a deck:** the lobby copies the host's deck (main board and commanders,
    basic lands left out, a printing per copy), seats at most one player per 45 cards, and deals three
    15-card packs a seat with a seeded shuffle, no card twice. It is a practice draft: free, picks never
    enter a collection, no Lore Seeker packs, and each player still gets a deck of their picks.
    (`draft.test.ts`, `drafts.test.ts`, `drafts.int.test.ts`)
17. **17Lands gets credit:** whenever bots and auto-pick use 17Lands ratings, the draft page says so at
    the top with a link (ADR 0032).

## Rochester and Winston

18. **Rochester: one pack at a time, face up for everyone.** Three packs a player, as in a booster
    draft, but only one is open at once, in the middle of the table. Players pick one card each in snake
    order, starting with the player whose pack it is and turning back at the end (0, 1, 2, 2, 1, 0); when
    it is empty the next pack opens. The cards left and every pick are public, the exception to rule 7.
    (`rochesterHolder`, `draft.test.ts`)
19. **Winston: two players, three piles.** Both players' packs (six in all) are shuffled into one
    face-down stack, with one card dealt to each of three piles. On a turn a player looks at the piles in
    order, skipping empty ones. Taking a pile drafts all of it, starts a new one with a card from the
    stack and ends the turn; passing adds a card from the stack to it and moves on. Passing the last pile
    drafts the top card of the stack unseen. With the stack empty, the last pile left to look at must be
    taken. The draft ends when the stack and the piles are empty. Only the player whose turn it is sees
    the pile they are looking at; pile sizes are public. An auto-pick, or a bot, takes the current
    pile. (`winston.ts`, `winston.test.ts`, `timers.ts` `actFor`)

## Bringing your own packs

20. **A player may pay with unopened packs** from their inventory instead of the entry fee, in every
    format but cube: exactly as many as the format opens (3, or 6 for Sealed), all of the draft's set and
    booster type. They are **reserved** while the lobby waits, so they can't be opened elsewhere;
    leaving, being kicked, the lobby closing or a reset gives them back unopened, and the start opens
    them into the draft. Players who pay and players who bring packs can share a table.
    (`reservePacksForDraft`, `drafts.test.ts`, `inventory.test.ts`; `economy.md` rule 18)

## Replay

21. **A finished draft can be replayed pick by pick,** at `/drafts/[id]/replay`: for every seat, what was
    in the pack at each pick, what was taken, and whether it was an auto-pick. Any signed-in player may
    watch it. An unfinished draft has no replay, so hidden cards can't leak. It is worked out from the
    stored packs and picks; nothing extra is saved. (`reconstructReplay`, `replay.test.ts`)

## Conspiracy drafts

14. **The draft-matters cards follow CR 905,** built in full to emulate a real draft: the order players
    act is the order their transactions take the draft lock; "reveal as you draft" facts are visible to
    everyone for the rest of the draft; face-up cards stay face up until the draft ends; cards removed
    from the draft (Cogwork Grinder, Animus of Predation) stay in the drafter's collection but out of the
    pool and deck; Lore Seeker's pack is an unopened booster from inventory or one bought at store price,
    from any set the app can open, its basics dealt out as in rule 6; a Canal Dredger drafter who cannot
    draft takes a last card passed to them anyway; a draft with these cards always finishes with every
    card drafted exactly once. (doc 18 §2 and §8; `conspiracy.test.ts`)

## Open decisions (found while writing this page)

- `FREE_BASICS_CAP`, the 2-minute length of one grace extension and the away threshold are constants,
  not host settings (doc 17 §14.3; the grace budget became one on 2026-12-13); doc 17 does not give
  the 40-second away threshold, the code does.
