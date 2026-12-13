import { sql, type SQL } from "drizzle-orm";
import type { DbExecutor } from "@/shared/db";
import { latestPriceJoin, textArray } from "@/shared/db";
import type { UserId } from "@/shared/kernel";
import type { Finish } from "@/shared/mtg";
import { parseSearch } from "@/shared/card-search";
import {
  COLLECTION_SECTIONS,
  colorFilter,
  foilCopy,
  searchCondition,
} from "@/modules/catalog/cards/queries/search-sql";

// How a player's cards are listed, filtered, sorted and exported, for the two collections that
// hold copies (the game collection and the real collection, design docs 7 and 16). Each module
// passes its own table as a `CopiesSource`, so this file names neither table and the real
// collection's table stays out of reach of every module but its own. Server code only.

/**
 * Where a collection's copies live. The SQL fragments read the table aliased "c": a row with
 * `user_id`, `printing_id`, `finish` and `quantity`, plus the arrival times below.
 */
export type CopiesSource = Readonly<{
  /** The table's name, as SQL. */
  table: SQL;
  /** When the newest copy of this stack arrived (the "newest first" sort). */
  newestArrival: SQL;
  /** The export's "first acquired" column. */
  firstArrival: SQL;
  /** The export's "last acquired" column. */
  lastArrival: SQL;
  /** Optional physical storage location column (real collection only). */
  location?: SQL;
}>;

/** How a collection page can be filtered and sorted. Empty fields don't filter. */
export type CollectionFilter = Readonly<{
  /** Card search text, Scryfall-style (design doc 15). `is:foil` means this copy is foil. */
  search?: string;
  setCode?: string;
  rarity?: string;
  /**
   * "W", "U", "B", "R", "G" (includes that color), "C" (colorless), "M" (multicolored), or a
   * combination's code such as "GU" (exactly those colors).
   */
  color?: string;
  finish?: Finish;
  /** Only copies acquired at or after this instant. */
  addedSince?: Date;
  /** How the page is divided into sections (feedback 2026-09-27: colors matter most). */
  sections: keyof typeof COLLECTION_SECTIONS;
  /** The order within each section. */
  sort: "newest" | "value" | "price" | "name" | "mana" | "set";
  page: number; // from 1
  /** Optional override for rows per page (1–60; defaults to 60). */
  pageSize?: number;
  /**
   * Stack different printings/finishes of the same card (by oracle_id, or per set when sectioned
   * by set), showing the most valuable one on top and returning every owned variant in `variants`.
   */
  stackPrintings?: boolean;
}>;

const COLLECTION_PAGE_SIZE = 60;

export type CollectionVariant = Readonly<{
  printingId: string;
  finish: Finish;
  quantity: number;
  /** Latest market price of one copy in this finish, or null if there's none. */
  price: number | null;
}>;

export type CollectionRow = Readonly<{
  printingId: string;
  finish: Finish;
  quantity: number;
  /** Latest market price of one copy in this finish, or null if there's none. */
  price: number | null;
  /** The section this card is in ("Blue", "Creatures", …), or "" without sections. */
  section: string;
  /** Mana value of the printing, for cross-collection sorting. */
  manaValue: number;
  /** When the newest copy of this stack arrived, or null if unknown. */
  lastAcquiredAt: Date | null;
  /**
   * Every owned printing/finish in this stack, most valuable first. Present when
   * `stackPrintings` is true; omitted otherwise.
   */
  variants?: readonly CollectionVariant[];
}>;

export type CollectionPage = Readonly<{
  rows: CollectionRow[];
  /** Over everything matching the filter, not just this page. */
  totals: { different: number; copies: number; valueCents: number };
  pageCount: number;
  /** Parts of the search that were ignored, to show under the box. */
  notes: readonly string[];
}>;

/** What a collection read gives when it may not show anything (no such owner, or not shared). */
export function emptyCollectionPage(): CollectionPage {
  return { rows: [], totals: { different: 0, copies: 0, valueCents: 0 }, pageCount: 1, notes: [] };
}

/** One row of an export: what the exporters need to know about a stack of copies. */
export type CollectionExportRow = Readonly<{
  name: string;
  setCode: string;
  collectorNumber: string;
  finish: Finish;
  rarity: string;
  quantity: number;
  priceCents: number | null;
  firstAcquired: string; // ISO date
  lastAcquired: string;
  location?: string | null;
}>;

/** One printing a player owns, as the card page lists it. */
export type OwnedPrintingCopy = Readonly<{
  printingId: string;
  setCode: string;
  collectorNumber: string;
  finish: Finish;
  quantity: number;
}>;

/**
 * One page of a player's collection (ADR 0006: one query, filters in SQL). The same card
 * conditions as the singles store's search, written once here because a module's queries only
 * read tables, never another module's code.
 */
export async function readCollectionPage(
  db: DbExecutor,
  userId: UserId,
  source: CopiesSource,
  filter: CollectionFilter,
): Promise<CollectionPage> {
  const parsed = parseSearch(filter.search ?? "");
  const conditions = [
    sql`c.user_id = ${userId}`,
    searchCondition(parsed.node, { userId, foil: foilCopy(sql`c.finish`) }),
  ];
  if (filter.setCode) conditions.push(sql`p.set_code = ${filter.setCode.toUpperCase()}`);
  if (filter.rarity) conditions.push(sql`p.rarity = ${filter.rarity}`);
  if (filter.finish) conditions.push(sql`c.finish = ${filter.finish}`);
  if (filter.color) conditions.push(colorFilter(filter.color));
  if (filter.addedSince) conditions.push(sql`${source.newestArrival} >= ${filter.addedSince}`);
  const where = sql.join(conditions, sql` and `);

  // The newest price of this finish; compute newest arrival only before paging when sorting or
  // filtering by it, otherwise only for the 60 rows on the page.
  const [sectionOrder, sectionLabel] = COLLECTION_SECTIONS[filter.sections];
  const needsArrivalUpfront = filter.sort === "newest" || filter.addedSince !== undefined;
  const stacked = filter.stackPrintings === true;
  const owned = sql`
    select c.user_id, c.printing_id, c.finish, c.quantity, p.oracle_id,
           p.name, p.set_code, p.collector_number, p.mana_value,
           s.release_date, ${sectionOrder} as section_order, ${sectionLabel} as section,
           lp.usd_cents as price
           ${needsArrivalUpfront ? sql`, ${source.newestArrival} as last_acquired_at` : sql``}
      from ${source.table} c
      join printings p on p.id = c.printing_id
      join card_sets s on s.code = p.set_code
      ${latestPriceJoin("c.printing_id", "c.finish")}
     where ${where}`;
  const order = {
    newest: sql`last_acquired_at desc nulls last, name`,
    value: sql`total_value_cents desc nulls last, name`,
    price: sql`price desc nulls last, name`,
    name: sql`name, set_code, finish`,
    mana: sql`mana_value, name, finish`,
    set: sql`set_code, nullif(regexp_replace(collector_number, '\\D', '', 'g'), '')::int nulls last, collector_number, finish`,
  }[filter.sort];
  const outerOrder =
    filter.sections === "set"
      ? sql`section_order, release_date desc, set_code, ${order}`
      : sql`section_order, ${order}`;
  const pageSize = Math.min(
    COLLECTION_PAGE_SIZE,
    Math.max(1, filter.pageSize ?? COLLECTION_PAGE_SIZE),
  );
  const offset = (Math.max(1, filter.page) - 1) * pageSize;

  const stackKeyExpr =
    filter.sections === "set" ? sql`set_code || ':' || oracle_id` : sql`oracle_id`;
  const totalsStackKeyExpr =
    filter.sections === "set" ? sql`p.set_code || ':' || p.oracle_id` : sql`p.oracle_id`;

  let pageQuery: SQL;
  if (stacked) {
    const stackedCtes = sql`
      owned as (${owned}),
      ranked as (
        select owned.*,
               ${stackKeyExpr} as stack_key,
               row_number() over (
                 partition by ${stackKeyExpr}
                 order by price desc nulls last,
                          (finish <> 'nonfoil') desc,
                          quantity desc,
                          release_date desc,
                          printing_id,
                          finish
               ) as variant_rank
          from owned
      ),
      stacks as (
        select top.user_id, top.oracle_id, top.printing_id, top.finish,
               agg.total_quantity as quantity, top.price, agg.total_value_cents,
               top.section_order, top.section, top.mana_value, top.release_date,
               top.set_code, top.name, top.collector_number,
               ${needsArrivalUpfront ? sql`agg.last_acquired_at,` : sql``}
               agg.variants
          from ranked top
          join (
            select stack_key,
                   sum(quantity)::int as total_quantity,
                   sum(price * quantity)::bigint as total_value_cents,
                   ${needsArrivalUpfront ? sql`max(last_acquired_at) as last_acquired_at,` : sql``}
                   json_agg(
                     json_build_object(
                       'printingId', printing_id,
                       'finish', finish,
                       'quantity', quantity,
                       'price', price
                     )
                     order by variant_rank
                   ) as variants
              from ranked
             group by stack_key
          ) agg on agg.stack_key = top.stack_key
         where top.variant_rank = 1
      )`;
    pageQuery = needsArrivalUpfront
      ? sql`
        with ${stackedCtes}
        select printing_id, finish, quantity, price, section, mana_value, last_acquired_at, variants
          from stacks
         order by ${outerOrder}
         limit ${pageSize} offset ${offset}
      `
      : sql`
        with ${stackedCtes},
        paged as (
          select user_id, oracle_id, printing_id, finish, quantity, price, total_value_cents,
                 section, mana_value, section_order, release_date, set_code, name,
                 collector_number, variants
            from stacks
           order by ${outerOrder}
           limit ${pageSize} offset ${offset}
        )
        select paged.printing_id, paged.finish, paged.quantity, paged.price, paged.section,
               paged.mana_value, arrival.last_acquired_at, paged.variants
          from paged
          join lateral (
            select max(a.last_acquired_at) as last_acquired_at
              from (
                select ${source.newestArrival} as last_acquired_at
                  from ${source.table} c
                  join printings p on p.id = c.printing_id
                 where c.user_id = paged.user_id
                   and p.oracle_id = paged.oracle_id
                   ${filter.sections === "set" ? sql`and p.set_code = paged.set_code` : sql``}
              ) a
          ) arrival on true
         order by ${outerOrder}
      `;
  } else {
    pageQuery = needsArrivalUpfront
      ? sql`
        select printing_id, finish, quantity, price, section, mana_value, last_acquired_at,
               null::json as variants
          from (
            select owned.*, (price * quantity)::bigint as total_value_cents
              from (${owned}) owned
          ) valued
         -- Sections first (a set's section by newest set), then the chosen order within each.
         order by ${outerOrder}
         limit ${pageSize} offset ${offset}
      `
      : sql`
        with paged as (
          select user_id, printing_id, finish, quantity, price,
                 (price * quantity)::bigint as total_value_cents,
                 section, mana_value, section_order, release_date, set_code, name, collector_number
            from (${owned}) owned
           order by ${outerOrder}
           limit ${pageSize} offset ${offset}
        )
        select paged.printing_id, paged.finish, paged.quantity, paged.price, paged.section,
               paged.mana_value, arrival.last_acquired_at, null::json as variants
          from paged
          join lateral (
            select ${source.newestArrival} as last_acquired_at
              from ${source.table} c
             where c.user_id = paged.user_id
               and c.printing_id = paged.printing_id
               and c.finish = paged.finish
          ) arrival on true
         order by ${outerOrder}
      `;
  }

  const [rows, totals] = await Promise.all([
    db.execute<{
      printing_id: string;
      finish: Finish;
      quantity: number;
      price: number | null;
      section: string;
      mana_value: number;
      last_acquired_at: Date | string | null;
      variants: CollectionVariant[] | null;
    }>(pageQuery),
    db.execute<{ different: number; copies: number; value_cents: number }>(sql`
      select ${stacked ? sql`count(distinct ${totalsStackKeyExpr})::int` : sql`count(*)::int`} as different,
             coalesce(sum(c.quantity), 0)::int as copies,
             coalesce(sum(lp.usd_cents * c.quantity), 0)::bigint as value_cents
        from ${source.table} c
        join printings p on p.id = c.printing_id
        ${parsed.node !== null ? sql`join card_sets s on s.code = p.set_code` : sql``}
        ${latestPriceJoin("c.printing_id", "c.finish")}
       where ${where}
    `),
  ]);
  const summary = totals.rows[0];
  return {
    rows: rows.rows.map((row) => ({
      printingId: row.printing_id,
      finish: row.finish,
      quantity: row.quantity,
      price: row.price === null ? null : Number(row.price),
      section: row.section,
      manaValue: Number(row.mana_value),
      lastAcquiredAt:
        row.last_acquired_at === null
          ? null
          : row.last_acquired_at instanceof Date
            ? row.last_acquired_at
            : new Date(row.last_acquired_at),
      ...(row.variants !== null
        ? {
            variants: row.variants.map((variant) => ({
              printingId: variant.printingId,
              finish: variant.finish,
              quantity: Number(variant.quantity),
              price: variant.price === null ? null : Number(variant.price),
            })),
          }
        : {}),
    })),
    totals: {
      different: summary.different,
      copies: summary.copies,
      valueCents: Number(summary.value_cents),
    },
    pageCount: Math.max(1, Math.ceil(summary.different / pageSize)),
    notes: parsed.notes,
  };
}

/** How many copies of one printing a player owns, per finish. */
export async function readCopiesOf(
  db: DbExecutor,
  userId: UserId,
  source: CopiesSource,
  printingId: string,
): Promise<Partial<Record<Finish, number>>> {
  return (await readCopiesOfMany(db, userId, source, [printingId])).get(printingId) ?? {};
}

/** How many copies of many printings a player owns, per finish, keyed by printing id. */
export async function readCopiesOfMany(
  db: DbExecutor,
  userId: UserId,
  source: CopiesSource,
  printingIds: readonly string[],
): Promise<Map<string, Partial<Record<Finish, number>>>> {
  if (printingIds.length === 0) return new Map();
  const rows = await db.execute<{ printing_id: string; finish: Finish; quantity: number }>(sql`
    select c.printing_id, c.finish, c.quantity from ${source.table} c
     where c.user_id = ${userId} and c.printing_id = any(${textArray(printingIds)})
  `);
  const byPrinting = new Map<string, Partial<Record<Finish, number>>>();
  for (const row of rows.rows) {
    const counts = byPrinting.get(row.printing_id) ?? {};
    counts[row.finish] = row.quantity;
    byPrinting.set(row.printing_id, counts);
  }
  return byPrinting;
}

/** Every copy of a card (any printing) a player owns, in set and number order. */
export async function readOwnedByOracle(
  db: DbExecutor,
  userId: UserId,
  source: CopiesSource,
  oracleId: string,
): Promise<OwnedPrintingCopy[]> {
  return (await readOwnedByOracles(db, userId, source, [oracleId])).get(oracleId) ?? [];
}

/** Every copy of many cards (any printing) a player owns, keyed by oracle id. */
export async function readOwnedByOracles(
  db: DbExecutor,
  userId: UserId,
  source: CopiesSource,
  oracleIds: readonly string[],
): Promise<Map<string, OwnedPrintingCopy[]>> {
  if (oracleIds.length === 0) return new Map();
  const rows = await db.execute<{
    oracle_id: string;
    printing_id: string;
    set_code: string;
    collector_number: string;
    finish: Finish;
    quantity: number;
  }>(sql`
    select p.oracle_id, c.printing_id, p.set_code, p.collector_number, c.finish, c.quantity
      from ${source.table} c
      join printings p on p.id = c.printing_id
     where c.user_id = ${userId} and p.oracle_id = any(${textArray(oracleIds)})
     order by p.oracle_id, p.set_code, p.collector_number, c.finish
  `);
  const byOracle = new Map<string, OwnedPrintingCopy[]>();
  for (const row of rows.rows) {
    const copies = byOracle.get(row.oracle_id) ?? [];
    copies.push({
      printingId: row.printing_id,
      setCode: row.set_code,
      collectorNumber: row.collector_number,
      finish: row.finish,
      quantity: row.quantity,
    });
    byOracle.set(row.oracle_id, copies);
  }
  return byOracle;
}

/** Every card a player has, with what the exporters need, in set and number order. */
export async function readCollectionExport(
  db: DbExecutor,
  userId: UserId,
  source: CopiesSource,
): Promise<CollectionExportRow[]> {
  const locationSelect = source.location ? sql`, ${source.location} as location` : sql``;
  const rows = await db.execute<{
    name: string;
    set_code: string;
    collector_number: string;
    finish: Finish;
    rarity: string;
    quantity: number;
    price: number | null;
    first_acquired: Date | null;
    last_acquired: Date | null;
    location?: string | null;
  }>(sql`
    select p.name, p.set_code, p.collector_number, c.finish, p.rarity, c.quantity,
           lp.usd_cents as price,
           ${source.firstArrival} as first_acquired,
           ${source.lastArrival} as last_acquired
           ${locationSelect}
      from ${source.table} c
      join printings p on p.id = c.printing_id
      ${latestPriceJoin("c.printing_id", "c.finish")}
     where c.user_id = ${userId}
     order by p.set_code, nullif(regexp_replace(p.collector_number, '\\D', '', 'g'), '')::int nulls last,
              p.collector_number, c.finish
  `);
  return rows.rows.map((row) => ({
    name: row.name,
    setCode: row.set_code,
    collectorNumber: row.collector_number,
    finish: row.finish,
    rarity: row.rarity,
    quantity: row.quantity,
    priceCents: row.price === null ? null : Number(row.price),
    firstAcquired: new Date(row.first_acquired ?? 0).toISOString(),
    lastAcquired: new Date(row.last_acquired ?? 0).toISOString(),
    ...(source.location ? { location: row.location ?? null } : {}),
  }));
}
