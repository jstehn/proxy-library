# 0032. Rate limited cards from 17Lands' public data dumps

- **Status:** Accepted (design doc 77)
- **Date:** 2026-11-30

## Context

Draft bots and auto-pick rate a card by its rarity, with the market price as a hint. Rarity is a
weak stand-in for how good a card is in limited. 17Lands collects Arena games and publishes two
things:

- **The site's API** (`card_ratings/data`). Their usage guidelines discourage scraping it without
  explicit permission.
- **Public data dumps.** Gzipped CSVs of games and picks per set and format, licensed CC BY 4.0.
  The guidelines encourage using these instead of the API.

Their guidelines also ask a tool built on their data to say so visibly, with a link, without
implying that 17Lands endorses it.

## Decision

1. **Read only the public game-data dumps, never the site API.**
   - A gateway in `catalog/infrastructure` (ADR 0007) streams one set's PremierDraft game data
     through gunzip and a CSV reader.
   - It totals games in hand and wins per card, then discards the file.
2. **Store only the totals.**
   - Games in hand and win rate in hand (GIH WR) per set and card, in `limited_ratings`.
   - Cards are matched by name inside the set; unmatched names are printed, not guessed.
3. **Sync by hand, one set at a time:** `pnpm worker sync-limited-ratings <SET>`. Nothing runs on
   a schedule until we know how big a dump is.
4. **Credit 17Lands wherever ratings are used.** The draft page shows "Bot and auto-pick card
   ratings from 17Lands" with a link, at the top of the table, whenever the set has ratings.
5. **Tests stay offline:** the gateway parses a recorded excerpt of a few rows.

## Consequences

- Bots pick like strong drafters in Arena-era sets (about 2020 on). Older sets keep the
  rarity-and-price strength, so drafts never depend on the sync having run.
- Each sync downloads one large file (probably hundreds of MB). It's manual for that reason.
- 17Lands promises no stable format for the dumps. The command checks the columns it needs and
  fails with a clear error rather than guessing.
- They may ask anyone to stop using their data. Removing it means emptying one table, and the
  bots fall back by themselves.
