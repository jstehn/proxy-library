import { sql } from "drizzle-orm";
import type { DbExecutor } from "@/shared/db";
import type { UserId } from "@/shared/kernel";
import {
  contestedCopies,
  type CardDemandInput,
  type ContestedCard,
  type DeckDemand,
} from "../domain/contested";
import { ownedCopies } from "./owned";

// Read model for contested cards across a player's active (non-archived) decks (design doc 81).

const IS_BASIC_LAND = sql`p.type_line ~ '^Basic\\y.*\\yLand\\y'`;

/**
 * Cards requested across 2+ of `userId`'s non-archived decks (`board <> 'maybe'`) whose combined
 * demand exceeds the player's owned copies (virtual + real). Excludes basic lands.
 */
export async function contestedCardsFor(
  db: DbExecutor,
  userId: UserId,
  options: Readonly<{ oracleIds?: readonly string[] }> = {},
): Promise<ContestedCard[]> {
  const oracleFilter =
    options.oracleIds && options.oracleIds.length > 0
      ? sql`and e.oracle_id = any(${sql.param([...new Set(options.oracleIds)])}::text[])`
      : sql``;

  const demandRows = await db.execute<{
    oracle_id: string;
    deck_id: number;
    deck_name: string;
    quantity: number;
  }>(sql`
    select e.oracle_id, d.id as deck_id, d.name as deck_name, sum(e.quantity)::int as quantity
      from deck_entries e
      join decks d on d.id = e.deck_id
     where d.owner_id = ${userId}
       and not d.archived
       and e.board <> 'maybe'
       ${oracleFilter}
       and not exists (
         select 1 from printings p
          where p.oracle_id = e.oracle_id and ${IS_BASIC_LAND}
       )
     group by e.oracle_id, d.id, d.name
     order by e.oracle_id, d.name, d.id
  `);

  if (demandRows.rows.length === 0) return [];

  const oracleIds = [...new Set(demandRows.rows.map((row) => row.oracle_id))];
  const ownedRows = await db.execute<{
    oracle_id: string;
    owned_game: number;
    owned_real: number;
  }>(sql`
    select p.oracle_id,
           coalesce(sum(c.quantity) filter (where not c.is_real), 0)::int as owned_game,
           coalesce(sum(c.quantity) filter (where c.is_real), 0)::int as owned_real
      from ${ownedCopies(userId, sql`true`)} c
      join printings p on p.id = c.printing_id
     where p.oracle_id = any(${sql.param(oracleIds)}::text[])
     group by p.oracle_id
  `);

  const ownedByOracle = new Map(
    ownedRows.rows.map((row) => [
      row.oracle_id,
      { ownedGame: row.owned_game, ownedReal: row.owned_real },
    ]),
  );

  const decksByOracle = new Map<string, DeckDemand[]>();
  for (const row of demandRows.rows) {
    const existing = decksByOracle.get(row.oracle_id) ?? [];
    existing.push({
      deckId: Number(row.deck_id),
      deckName: row.deck_name,
      quantity: row.quantity,
    });
    decksByOracle.set(row.oracle_id, existing);
  }

  const inputs: CardDemandInput[] = [];
  for (const [oracleId, decks] of decksByOracle) {
    const owned = ownedByOracle.get(oracleId) ?? { ownedGame: 0, ownedReal: 0 };
    inputs.push({
      oracleId,
      ownedGame: owned.ownedGame,
      ownedReal: owned.ownedReal,
      decks,
    });
  }

  return contestedCopies(inputs);
}
