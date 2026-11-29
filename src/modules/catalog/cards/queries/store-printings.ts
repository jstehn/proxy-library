import { sql } from "drizzle-orm";
import { latestPricesByFinish, textArray, type DbExecutor } from "@/shared/db";
import type { Actor } from "@/modules/accounts";

/** One printing of a card that the store sells, with the newest price in each finish (cents). */
export type StorePrinting = Readonly<{
  printingId: string;
  set: string;
  number: string;
  variant: string;
  prices: Readonly<Record<string, number>>;
}>;

type StorePrintingRow = {
  oracle_id: string;
  id: string;
  set_code: string;
  collector_number: string;
  variant_label: string;
  name: string;
  prices: Record<string, number> | null;
};

function maxPriceOf(prices: Readonly<Record<string, number>>): number | null {
  const values = Object.values(prices);
  return values.length === 0 ? null : Math.max(...values);
}

function toSortedStorePrintings(rows: readonly StorePrintingRow[], limit: number): StorePrinting[] {
  const mapped = rows.map((row) => {
    const prices = row.prices ?? {};
    return {
      printing: {
        printingId: row.id,
        set: row.set_code,
        number: row.collector_number,
        variant: row.variant_label,
        prices,
      },
      maxPrice: maxPriceOf(prices),
      name: row.name,
    };
  });
  mapped.sort((left, right) => {
    if (left.maxPrice !== right.maxPrice) {
      if (left.maxPrice === null) return 1;
      if (right.maxPrice === null) return -1;
      return right.maxPrice - left.maxPrice;
    }
    return left.name.localeCompare(right.name);
  });
  return mapped.slice(0, limit).map((entry) => entry.printing);
}

/** The printings of a card (by exact name) found in the store, highest-priced first, up to `limit`. */
export async function storePrintingsOfCard(
  db: DbExecutor,
  _actor: Actor,
  name: string,
  limit: number,
): Promise<StorePrinting[]> {
  const rows = await db.execute<StorePrintingRow>(sql`
    select p.oracle_id, p.id, p.set_code, p.collector_number, p.variant_label, p.name,
           ${latestPricesByFinish("p.id")} as prices
      from printings p
      join card_sets s on s.code = p.set_code and s.is_enabled
     where lower(p.name) = lower(${name})
  `);
  return toSortedStorePrintings(rows.rows, limit);
}

/** Store printings for many cards (by oracle id) in one query, keyed by oracle id. */
export async function storePrintingsOfCards(
  db: DbExecutor,
  oracleIds: readonly string[],
  limit: number,
): Promise<Map<string, StorePrinting[]>> {
  if (oracleIds.length === 0) return new Map();
  const rows = await db.execute<StorePrintingRow>(sql`
    select p.oracle_id, p.id, p.set_code, p.collector_number, p.variant_label, p.name,
           ${latestPricesByFinish("p.id")} as prices
      from printings p
      join card_sets s on s.code = p.set_code and s.is_enabled
     where p.oracle_id = any(${textArray(oracleIds)})
  `);
  const grouped = new Map<string, StorePrintingRow[]>();
  for (const row of rows.rows) {
    const list = grouped.get(row.oracle_id) ?? [];
    list.push(row);
    grouped.set(row.oracle_id, list);
  }
  const byOracle = new Map<string, StorePrinting[]>();
  for (const [oracleId, group] of grouped) {
    byOracle.set(oracleId, toSortedStorePrintings(group, limit));
  }
  return byOracle;
}

/** Distinct enabled set codes where a card (by oracle id) was printed, sorted alphabetically. */
export async function setCodesOfCard(db: DbExecutor, oracleId: string): Promise<string[]> {
  return (await setCodesOfCards(db, [oracleId])).get(oracleId) ?? [];
}

/** Distinct enabled set codes for many cards in one query, keyed by oracle id. */
export async function setCodesOfCards(
  db: DbExecutor,
  oracleIds: readonly string[],
): Promise<Map<string, string[]>> {
  if (oracleIds.length === 0) return new Map();
  const rows = await db.execute<{ oracle_id: string; set_code: string }>(sql`
    select distinct p.oracle_id, p.set_code
      from printings p
      join card_sets s on s.code = p.set_code and s.is_enabled
     where p.oracle_id = any(${textArray(oracleIds)})
     order by p.oracle_id, p.set_code
  `);
  const byOracle = new Map<string, string[]>();
  for (const row of rows.rows) {
    const list = byOracle.get(row.oracle_id) ?? [];
    list.push(row.set_code);
    byOracle.set(row.oracle_id, list);
  }
  return byOracle;
}
