import type pg from "pg";
import { type Tag, type Theme } from "@/shared/mtg";
import type { ProfileLine } from "@/modules/decks/core/domain/stats";
import type { CandidateCard } from "@/modules/decks/scoring/domain/suggest";

// What the two weight-fitting scripts (fit-rating-weights.ts, fit-cut-weights.ts) read from the
// catalog: Commander precon decklists, turned into the lines and candidates the scorer rates.

export type DeckLine = ProfileLine &
  Readonly<{
    oracleId: string;
    name: string;
    candidate: CandidateCard;
  }>;

export type DeckCardJson = {
  printingId: string;
  count: number;
  board?: "main" | "commander" | "side";
};

export type PrintingRow = {
  id: string;
  oracle_id: string;
  name: string;
  type_line: string;
  mana_value: number;
  rarity: string;
  keywords: string[];
  produced_mana: string[];
  role_tags: string[];
  theme_tags: string[];
  is_game_changer: boolean;
  edhrec_rank: number | null;
  faces: Array<{ text?: string }>;
};

/** The printing columns both scripts select, with the card's role and theme tags. */
export const PRINTING_COLUMNS = `id, oracle_id, name, type_line, mana_value, rarity,
  keywords, produced_mana,
  coalesce((select role_tags from card_features f where f.oracle_id = printings.oracle_id), '{}') AS role_tags,
  coalesce((select theme_tags from card_features f where f.oracle_id = printings.oracle_id), '{}') AS theme_tags,
  is_game_changer, edhrec_rank, faces`;

/** Commander precons big enough to be a whole deck. */
export const COMMANDER_PRECONS_SQL = `SELECT set_code, name, cards
  FROM deck_lists
  WHERE type ILIKE '%commander%' AND jsonb_array_length(cards) >= 90
  ORDER BY set_code, name`;

export type PreconRow = { set_code: string; name: string; cards: DeckCardJson[] };

export function toCandidate(row: PrintingRow): CandidateCard {
  const text = (row.faces ?? [])
    .map((face) => face.text ?? "")
    .filter(Boolean)
    .join("\n//\n");
  return {
    oracleId: row.oracle_id,
    name: row.name,
    typeLine: row.type_line,
    manaValue: row.mana_value,
    text,
    keywords: row.keywords ?? [],
    roles: (row.role_tags ?? []) as Tag[],
    themes: (row.theme_tags ?? []) as Theme[],
    rarity: row.rarity,
    priceCents: null,
    pool: "store",
    edhrecRank: row.edhrec_rank,
    isGameChanger: row.is_game_changer,
  };
}

/** A precon's cards as deck lines, skipping printings the catalog doesn't have. */
export async function deckLinesOf(pool: pg.Pool, cards: readonly DeckCardJson[]) {
  const ids = [...new Set(cards.map((card) => card.printingId))];
  const { rows } = await pool.query<PrintingRow>(
    `SELECT ${PRINTING_COLUMNS} FROM printings WHERE id = ANY($1::text[])`,
    [ids],
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  const lines: DeckLine[] = [];
  for (const entry of cards) {
    const row = byId.get(entry.printingId);
    if (!row) continue;
    const candidate = toCandidate(row);
    lines.push({
      oracleId: row.oracle_id,
      name: row.name,
      board: entry.board ?? "main",
      quantity: entry.count,
      typeLine: row.type_line,
      manaValue: row.mana_value,
      text: candidate.text,
      keywords: candidate.keywords,
      // The deck's profile and stats read roles and themes off the line itself.
      roles: candidate.roles,
      themes: candidate.themes,
      producedMana: row.produced_mana ?? [],
      priceCents: null,
      candidate,
    });
  }
  return lines;
}
