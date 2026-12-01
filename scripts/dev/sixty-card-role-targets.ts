import { readFileSync } from "node:fs";
import pg from "pg";
import { deckStats, TARGETED_TAGS, type TargetedTag } from "@/modules/decks/core/domain/stats";
import { deckLinesOf, type DeckCardJson, type DeckLine } from "./rating-fit-data";

// Role counts of real 60-card decks (design doc 76, step 6): the median number of ramp, draw,
// removal and wipe cards per group of decks, counted with the app's own role tags, to set
// `FORMAT_RULES` role targets from data instead of by hand. Prints numbers; a person decides
// whether to paste them, still as guides.
//
// Sources:
// - MTGJSON deck lists already in the catalog, by type (default: Wizards' "Event Deck"s, 60-card
//   Standard decks built for tournaments, 2011-2015).
// - `--file decks.json`: recorded tournament decklists, offline, as
//   [{ "group": "Modern Boros Energy", "cards": [{ "name": "Ajani, Nacatl Pariah", "count": 4 }] }]
//   with "board": "side" for sideboard cards.
//
// Run: pnpm exec tsx scripts/dev/sixty-card-role-targets.ts [--type "Event Deck"] [--file path]

type RecordedDeck = {
  group: string;
  cards: Array<{ name: string; count: number; board?: "main" | "side" }>;
};

type Deck = { group: string; lines: DeckLine[] };

function optionValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function catalogDecks(pool: pg.Pool, type: string): Promise<Deck[]> {
  const { rows } = await pool.query<{ name: string; cards: DeckCardJson[] }>(
    `SELECT name, cards FROM deck_lists WHERE type = $1 ORDER BY set_code, name`,
    [type],
  );
  const decks: Deck[] = [];
  for (const row of rows) decks.push({ group: type, lines: await deckLinesOf(pool, row.cards) });
  return decks;
}

/** Recorded decks, each card resolved by name to one of its printings. */
async function recordedDecks(pool: pg.Pool, path: string): Promise<Deck[]> {
  const recorded = JSON.parse(readFileSync(path, "utf8")) as RecordedDeck[];
  const names = [...new Set(recorded.flatMap((deck) => deck.cards.map((card) => card.name)))];
  const { rows } = await pool.query<{ name: string; id: string }>(
    // Decklists name a double-faced card by its front face; the catalog stores "Front // Back".
    `SELECT DISTINCT ON (front) front AS name, id
       FROM (SELECT split_part(name, ' // ', 1) AS front, id FROM printings) faces
      WHERE front = ANY($1::text[])
      ORDER BY front, id`,
    [names],
  );
  const printingOf = new Map(rows.map((row) => [row.name, row.id]));
  const missing = names.filter((name) => !printingOf.has(name));
  if (missing.length > 0) console.log(`Not in the catalog, left out: ${missing.join(", ")}`);
  const decks: Deck[] = [];
  for (const deck of recorded) {
    const cards: DeckCardJson[] = deck.cards
      .filter((card) => printingOf.has(card.name))
      .map((card) => ({
        printingId: printingOf.get(card.name)!,
        count: card.count,
        board: card.board ?? "main",
      }));
    decks.push({ group: deck.group, lines: await deckLinesOf(pool, cards) });
  }
  return decks;
}

function report(decks: readonly Deck[]) {
  const groups = new Map<string, Deck[]>();
  for (const deck of decks) groups.set(deck.group, [...(groups.get(deck.group) ?? []), deck]);
  if (groups.size > 1) groups.set("all", [...decks]);
  for (const [group, members] of groups) {
    const counts = members.map((deck) => deckStats(deck.lines).tags);
    const medians = Object.fromEntries(
      TARGETED_TAGS.map((tag) => [tag, median(counts.map((count) => count[tag]))]),
    ) as Record<TargetedTag, number>;
    console.log(`${group} (${members.length} decks): ${JSON.stringify(medians)}`);
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const pool = new pg.Pool({ connectionString: url });
  try {
    const file = optionValue("--file");
    const decks = file
      ? await recordedDecks(pool, file)
      : await catalogDecks(pool, optionValue("--type") ?? "Event Deck");
    if (decks.length === 0) {
      console.log("No decks found.");
      return;
    }
    report(decks);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
