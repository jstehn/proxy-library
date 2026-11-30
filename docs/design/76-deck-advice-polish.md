# Design: deck advice polish (words over scores, better cuts)

- **Phase:** 76
- **Status:** **Approved** (owner, 2026-11-30), with the defaults in section 6.
- **Related ADRs:** 0007 (external data ACL), 0023 (design-first workflow), 0027 (versioned card features)
- **Lesson:** yes (label leakage when fitting a second model on the same features; versioned derived data and backfills; turning numbers into honest words)
- **Module pages:** [decks-scoring.md](../modules/decks-scoring.md), [card-features.md](../modules/card-features.md), [decks-core.md](../modules/decks-core.md)
- **Task board:** tududi project 32 ("4. Deck Advice Polish"), steps 2 to 6.

## 1. Purpose & scope

The MCP tools already treat deck advice as ideas in words (owner, 2026-11-19), but the builder
still shows numbers, the cut ranking can offer a card the deck needs, and one card feature reads
reminder text. This phase lines the builder up with the tools and fixes those inputs. It touches
`decks/scoring` (domain and the builder panels), `catalog/cards` (one recognizer) and
`decks/core` (`FORMAT_RULES` numbers only).

**Out of scope:** new suggestion sources, changes to the MCP tools' output (already in words),
new tables, and any runtime fetch of tournament data (step 6 is a dev script, like the weight fit).

## 2. What I found

| Item              | Where                                           | Today                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rating badge      | `suggestions-panel.tsx:186`                     | A 0–100 number per suggestion; its tooltip lists parts with signed logit numbers. The words line under it already exists (`reasonText`).                                                                                                                                                                                                                                                                                                                                                                    |
| Optimizer numbers | `cuts-panel.tsx:246, 268`                       | "Score: 41.2 → 44.0 (+2.8)" and "Card rating +7" per swap.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Similarity %      | `labels.ts:158, 191, 207`                       | "Reads like deck (62% sim)", "Similar effect (71% match)". The domain types carry `similarityPct` (`suggest.ts`, `cuts.ts`, `swaps.ts`, `replacements.ts`, `semantic-search.ts`).                                                                                                                                                                                                                                                                                                                           |
| Cut weights       | `cuts.ts` → `rateCard` with `weightsForBracket` | Same weights as suggestions; `roleNeed` (0.64 per unit) is small next to quality and EDHREC, so Rampant Growth can rank as a cut in a ramp-short deck while the panel also says "cutting it would leave a gap".                                                                                                                                                                                                                                                                                             |
| Tap-mana          | `recognizers/tap-mana.ts`                       | `isSource = producedMana.length > 0 \|\| /{T}…Add {/` on printed text. **154** cards match the regex only through reminder text, but every one of them also has Scryfall `produced_mana`, so stripping reminder text alone changes nothing for `isSource`. The real source of false positives is `produced_mana`: **306** non-land cards have it with no "add mana" in their own text (Treasure and Powerstone makers, Pirate's Pillage, Prizefight…). Consumers: `decks/play` (cast-by-turn, sample draw). |
| 60-card targets   | `format-rules.ts:73`                            | `{ ramp: 4, draw: 6, removal: 6, wipe: 2 }`, hand-set. MTGJSON's `deck_lists` holds precons, Jumpstart, Challenger/Event decks and the like, no tournament results.                                                                                                                                                                                                                                                                                                                                         |

## 3. Plan per step

### Step 2: reasons in words instead of the rating badge

- Remove the number badge from `SuggestionRow`. Keep the order (still by rating).
- Lead with the **top two reasons** in words (the existing `reasonText` line, newly ordered by
  each reason's rating part so the strongest comes first), and make the tooltip the full list of parts **in words, no numbers**, positive
  parts first, then "against it: …" for penalties.
- Optimizer: replace "Score: a → b" with a sentence ("These swaps fit the deck better: …") and
  "Card rating +7" with the swap's reasons, reusing `swapReasonText`.
- `CardRating.rating` stays in the domain (sorting, tests, calibration); only the UI stops showing it.

### Step 3: similarity in words

- Replace `similarityPct: number` in the reason unions with `closeness: "close" | "some"`,
  decided in the domain from one named threshold per use (embedding baseline already lives in
  `rating-weights.ts`). Words: "Reads much like your deck" / "Reads a bit like your deck";
  "Does nearly the same thing" / "Does a similar thing".
- For swaps, add the facts the reason can state plainly: "same role (ramp), same mana value" when
  the cut and the add share a targeted role and mana value; this is what future-ideas.md asked for.
- `semantic-search.ts` and `replacements.ts` keep their numbers for **sorting** but stop exposing
  the percentage in output types.

### Step 4: separate weights for cuts

- **Data (no new source):** for each Commander precon whose commander has EDHREC data, a precon
  card with low inclusion under that commander (players took it out) is a _cut_ example; a precon
  card with high inclusion is a _keep_ example. Both tables are already in the database
  (`deck_lists`, `edhrec_commander_cards`).
- **Leakage:** the label comes from EDHREC inclusion, and EDHREC inclusion/lift are features of
  `rateCard`. The fit must zero those two features, or the model just learns "low inclusion =
  cut". At run time cut ranking still uses EDHREC like today, through the existing weights for
  those two parts.
- **Shape:** `fit-rating-weights.ts --cuts` prints a `CUT_WEIGHTS_BY_TIER` table next to the
  suggestion one; `rateCard` gets a `purpose: "suggest" | "cut"` option that picks the table.
- **Guard rail, independent of the fit:** a card whose role is at or under target (`neededRole`)
  never ranks above a card with no needed role. Small, predictable, and it makes the panel's
  "would leave a gap" text agree with the order.

### Step 5: tap-mana from the card's own text

- Read each face through `plainText` from `@/shared/mtg` (reminder text removed), as the
  effects, grants and bracket-flag recognizers already do.
- `isSource`: lands with `produced_mana`, or any card whose own text has "{T}… Add". Treasure,
  Powerstone, Gold and other token makers are **not** tap-mana sources; that's ramp, which the
  role tags already cover.
- Typed duals (Badlands, Breeding Pool) lose the reminder "({T}: Add {B} or {R}.)" but stay
  sources through `produced_mana` with amount 1. A test pins this.
- Bump `FEATURES_VERSION` 9 → 10; the nightly sync backfills, or `pnpm worker sync features` now.

### Step 6: 60-card role targets from decklists

- A dev script (`scripts/dev/fit-sixty-card-targets.ts`) reads a **recorded** set of tournament
  decklists from a checked-in fixture, tags each card with the app's role tags from
  `card_features`, and prints medians per format (and per archetype where the list has one).
  The numbers go into `FORMAT_RULES` by hand, still as guides, with the date and source in a
  comment, like the rating weights.
- No runtime gateway, no table: tournament data is only an input to a one-off fit.

## 4. Invariants

1. The builder shows no 0–100 rating, logit, "score" or similarity percentage anywhere.
2. Every reason shown has words from `labels.ts`; a reason kind with no words fails the
   exhaustive switch at compile time.
3. A card whose targeted role is at or under target never ranks as a cut above a card with no
   such role (same deck, same pool).
4. Cut weights are fitted with EDHREC features zeroed; the script asserts it.
5. `tapMana.isSource` is false for a non-land whose plain text has no "{T}… Add".

## 5. Test plan

- Domain: `cuts.test.ts` (invariant 3 with a ramp-short deck holding Rampant Growth),
  `tap-mana` recognizer tests (Powerstone maker, Treasure maker, Badlands, Llanowar Elves, Sol
  Ring, Gilded Lotus), `labels` tests for the new words, `swaps.test.ts` for "same role, same
  mana value".
- Component: suggestion row renders reasons and no number (existing builder tests).
- Feature version: registry test that the version changed with the recognizer.
- No integration or e2e changes expected beyond updated text assertions.

## 6. Decisions

The owner approved the plan without choosing between the options, so the leaning option of each
holds: (1) step 6 uses option (a) if the site's terms allow it, else (b); (2) the optimizer stays,
in words only; (3) "not a source" is fine for now; (4) if the cut fit is weak, only the guard
rail ships. The questions as asked:

1. **Step 6 source.** Options: (a) MTGO League/Challenge results from magic.gg, saved once as a
   fixture; (b) a hand-recorded set of recent event top-8s per format; (c) skip step 6 and keep
   the hand-set guides. I'd lean to (a) for Standard, Pioneer and Modern, recorded once, if the
   site's terms allow it; otherwise (b).
2. **Optimizer.** Keep the optimizer button with words only (step 2 above), or drop the optimizer
   section since swaps already cover it?
3. **Treasure makers and cast-by-turn.** With step 5 they stop counting as tap-mana sources in the
   cast simulator. Should the simulator model them as one-shot mana instead, or is "not a source"
   fine for now?
4. **Cut weights if the fit is weak.** If the cut fit doesn't separate cut/keep better than the
   current weights (held-out AUC), ship only the guard rail (invariant 3) and record the result.

## 7. Progress (branch `deck-advice-polish`)

| Step                   | State                                | Commit           | Notes                                                                                                                                                                                                                                                                                                                  |
| ---------------------- | ------------------------------------ | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2. Reasons in words    | done                                 | fa1f4cf          | Suggestion reasons ordered strongest first; "cards like this" keeps shared roles first.                                                                                                                                                                                                                                |
| 3. Similarity in words | done                                 | 56097f6          | `closeness.ts`: close from 0.7 (to the deck) and 0.8 (cut vs. add).                                                                                                                                                                                                                                                    |
| 4. Cut weights         | guard rail shipped; fit run, no gain | 2248e7c, 1cb9846 | Run 2026-11-30 after `sync-edhrec` (200 commanders): only 4 precons had EDHREC data for their commander. Held-out AUC, suggestion vs. cut weights: casual 0.870 / 0.870, upgraded 0.869 / 0.867, optimized 0.863 / 0.847. No cut table ships (decision 4). Worth running again once more precon commanders are synced. |
| 5. Tap-mana            | done                                 | 926c003          | Wider than planned: "repeatable mana" covers loyalty abilities, multi-sentence tap abilities and "at the beginning of" triggers. 603 cards stop being sources, 2 start. Land auras (Utopia Sprawl) are no longer sources.                                                                                              |
| 6. 60-card targets     | script done; numbers waiting         | ea6a06a          | Event Decks give ramp 1, draw 2, removal 7, wipes 0. `FORMAT_RULES` unchanged until a tournament source is recorded.                                                                                                                                                                                                   |

Found on the way: the fit scripts' deck lines carried no roles or themes, so the fitted rating
weights (2026-11-13) were fitted with every role as a gap and no deck themes. Fixed in ea6a06a;
refitting `RATING_WEIGHTS_BY_TIER` is a follow-up.
