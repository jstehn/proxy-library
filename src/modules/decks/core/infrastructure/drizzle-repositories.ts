import { and, count, eq, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { PrintingId } from "@/modules/catalog";
import { type DbExecutor, newestDayPrices } from "@/shared/db";
import { UserId } from "@/shared/kernel";
import { type Finish, FinishSchema } from "@/shared/mtg";
import type {
  CardLookup,
  CardQuery,
  CopyDeckSource,
  DeckFolderRepository,
  DeckRepository,
  ResolvedCard,
  ResolveOptions,
} from "../application/ports";
import { MOST_SPECIAL_FIRST, ownedCopies, STANDARD_FIRST } from "../queries/owned";
import {
  BOARDS,
  DeckId,
  DeckOrigin,
  FORMATS,
  GROUPINGS,
  isValidPublicToken,
  type Deck,
  type Format,
  type PrintingFacts,
} from "../domain/deck";
import { isBracket } from "../domain/brackets";
import { DeckFolderId, type DeckFolder, type DeckOrganization } from "../domain/folders";
import { tidyHeadings } from "../domain/headings";

import { deckEntries, deckFolders, decks } from "./schema";

export function drizzleDeckRepository(db: DbExecutor): DeckRepository {
  async function create(input: {
    ownerId: UserId;
    name: string;
    format: Format;
    origin?: DeckOrigin | null;
    usesRealCards?: boolean;
    at: Date;
  }) {
    const [row] = await db
      .insert(decks)
      .values({
        ownerId: input.ownerId,
        name: input.name,
        format: input.format,
        origin: input.origin ? DeckOrigin.toText(input.origin) : null,
        // On for every new deck (design doc 16, section 7); decks made before it stay off.
        usesRealCards: input.usesRealCards ?? true,
        createdAt: input.at,
        updatedAt: input.at,
      })
      .returning({ id: decks.id });
    return DeckId.of(row.id);
  }

  async function countFor(ownerId: UserId): Promise<number> {
    const [row] = await db.select({ total: count() }).from(decks).where(eq(decks.ownerId, ownerId));
    return row.total;
  }

  async function loadDeckWithEntries(
    row: typeof decks.$inferSelect | undefined,
  ): Promise<Deck | null> {
    if (row === undefined) return null;
    const entries = await db.select().from(deckEntries).where(eq(deckEntries.deckId, row.id));
    return {
      id: DeckId.of(row.id),
      ownerId: UserId.of(row.ownerId),
      name: row.name,
      format: z.enum(FORMATS).parse(row.format),
      usesRealCards: row.usesRealCards,
      strictOwnership: row.strictOwnership,
      targetBracket:
        row.targetBracket !== null && isBracket(row.targetBracket) ? row.targetBracket : null,
      grouping: z.enum(GROUPINGS).parse(row.grouping),
      headings: row.headingOrder,
      entries: entries.map((entry) => ({
        oracleId: entry.oracleId,
        board: z.enum(BOARDS).parse(entry.board),
        quantity: entry.quantity,
        printingId: entry.printingId === null ? null : PrintingId.of(entry.printingId),
        finish: entry.finish === null ? null : FinishSchema.parse(entry.finish),
        heading: entry.heading,
        note: entry.note,
        tags: entry.tags,
        ...(entry.role !== null ? { role: entry.role } : {}),
        ...(entry.pinned ? { pinned: true } : {}),
      })),
    };
  }

  async function lockOwned(deckId: DeckId, ownerId: UserId): Promise<Deck | null> {
    const [row] = await db
      .select()
      .from(decks)
      .where(and(eq(decks.id, deckId), eq(decks.ownerId, ownerId)))
      .for("update");
    return loadDeckWithEntries(row);
  }

  async function findReadable(source: CopyDeckSource): Promise<Deck | null> {
    if (source.kind === "deck") {
      const [row] = await db
        .select()
        .from(decks)
        .where(
          and(
            eq(decks.id, source.deckId),
            or(eq(decks.ownerId, source.viewerId), eq(decks.visibility, "shared")),
          ),
        );
      return loadDeckWithEntries(row);
    }
    if (!isValidPublicToken(source.token)) return null;
    const [row] = await db.select().from(decks).where(eq(decks.publicToken, source.token));
    return loadDeckWithEntries(row);
  }

  async function save(untidy: Deck, at: Date): Promise<void> {
    const deck = tidyHeadings(untidy);
    await db
      .update(decks)
      .set({
        name: deck.name,
        format: deck.format,
        usesRealCards: deck.usesRealCards,
        strictOwnership: deck.strictOwnership,
        targetBracket: deck.targetBracket,
        grouping: deck.grouping,
        headingOrder: [...deck.headings],
        updatedAt: at,
      })
      .where(eq(decks.id, deck.id));
    // Replace the entries: simpler than working out what changed, and a deck is small.
    await db.delete(deckEntries).where(eq(deckEntries.deckId, deck.id));
    if (deck.entries.length > 0) {
      await db.insert(deckEntries).values(
        deck.entries.map((entry) => ({
          ...entry,
          tags: [...(entry.tags ?? [])],
          role: entry.role ?? null,
          pinned: entry.pinned ?? false,
          deckId: deck.id,
        })),
      );
    }
  }

  async function lockOrganization(
    deckId: DeckId,
    ownerId: UserId,
  ): Promise<DeckOrganization | null> {
    const [row] = await db
      .select({
        folderId: decks.folderId,
        tags: decks.tags,
        pinned: decks.pinned,
        archived: decks.archived,
      })
      .from(decks)
      .where(and(eq(decks.id, deckId), eq(decks.ownerId, ownerId)))
      .for("update");
    if (row === undefined) return null;
    return {
      folderId: row.folderId === null ? null : DeckFolderId.of(row.folderId),
      tags: row.tags,
      pinned: row.pinned,
      archived: row.archived,
    };
  }

  async function saveOrganization(deckId: DeckId, organization: DeckOrganization): Promise<void> {
    await db
      .update(decks)
      .set({
        folderId: organization.folderId,
        tags: [...organization.tags],
        pinned: organization.pinned,
        archived: organization.archived,
      })
      .where(eq(decks.id, deckId));
  }

  async function remove(deckId: DeckId): Promise<void> {
    await db.delete(decks).where(eq(decks.id, deckId)); // entries go with it (on delete cascade)
  }

  async function deleteAllOf(ownerId: UserId): Promise<number> {
    const deleted = await db
      .delete(decks)
      .where(eq(decks.ownerId, ownerId))
      .returning({ id: decks.id }); // entries go with them (on delete cascade)
    return deleted.length;
  }

  return {
    create,
    countFor,
    lockOwned,
    findReadable,
    save,
    lockOrganization,
    saveOrganization,
    delete: remove,
    deleteAllOf,
  };
}

export function drizzleDeckFolderRepository(db: DbExecutor): DeckFolderRepository {
  async function countFor(ownerId: UserId): Promise<number> {
    const [row] = await db
      .select({ total: count() })
      .from(deckFolders)
      .where(eq(deckFolders.ownerId, ownerId));
    return row.total;
  }

  async function findOwned(folderId: DeckFolderId, ownerId: UserId): Promise<DeckFolder | null> {
    const [row] = await db
      .select()
      .from(deckFolders)
      .where(and(eq(deckFolders.id, folderId), eq(deckFolders.ownerId, ownerId)))
      .for("update");
    if (row === undefined) return null;
    return {
      id: DeckFolderId.of(row.id),
      ownerId: UserId.of(row.ownerId),
      name: row.name,
    };
  }

  async function nameExists(
    ownerId: UserId,
    name: string,
    excludeId?: DeckFolderId,
  ): Promise<boolean> {
    const conditions = [
      eq(deckFolders.ownerId, ownerId),
      sql`lower(${deckFolders.name}) = lower(${name})`,
    ];
    if (excludeId !== undefined) {
      conditions.push(ne(deckFolders.id, excludeId));
    }
    const rows = await db
      .select({ id: deckFolders.id })
      .from(deckFolders)
      .where(and(...conditions))
      .limit(1);
    return rows.length > 0;
  }

  async function create(input: { ownerId: UserId; name: string; at: Date }): Promise<DeckFolderId> {
    const [row] = await db
      .insert(deckFolders)
      .values({
        ownerId: input.ownerId,
        name: input.name,
        createdAt: input.at,
      })
      .returning({ id: deckFolders.id });
    return DeckFolderId.of(row.id);
  }

  async function rename(folderId: DeckFolderId, name: string): Promise<void> {
    await db.update(deckFolders).set({ name }).where(eq(deckFolders.id, folderId));
  }

  async function remove(folderId: DeckFolderId): Promise<void> {
    await db.delete(deckFolders).where(eq(deckFolders.id, folderId));
  }

  return { countFor, findOwned, nameExists, create, rename, delete: remove };
}

export function drizzleCardLookup(db: DbExecutor): CardLookup {
  async function exists(oracleId: string): Promise<boolean> {
    const result = await db.execute(
      sql`select 1 from printings where oracle_id = ${oracleId} limit 1`,
    );
    return result.rows.length > 0;
  }

  async function resolve(
    ownerId: UserId,
    queries: readonly CardQuery[],
    options: ResolveOptions,
  ): Promise<Map<number, ResolvedCard>> {
    if (queries.length === 0) return new Map();
    // The copies that count as this player's in the deck (real ones only if it uses them).
    const owned = ownedCopies(ownerId, sql`${options.includeReal}`);
    const indices = queries.map((_, index) => index);
    const names = queries.map((query) => query.name);
    const lowerNames = queries.map((query) => query.name.toLowerCase());
    const setCodes = queries.map((query) => query.setCode ?? "");
    const collectorNumbers = queries.map((query) => query.collectorNumber ?? "");
    const cheapestCte =
      options.unnamedPrinting === "cheapest"
        ? sql`,
          newest_prices as (
            select np.printing_id, min(np.usd_cents) as usd_cents
              from ${newestDayPrices()} np
             where np.printing_id in (select id from matched_printings)
             group by np.printing_id
          )`
        : sql``;
    const cheapestJoin =
      options.unnamedPrinting === "cheapest"
        ? sql`left join newest_prices np on np.printing_id = p.id`
        : sql``;
    // An unowned line that names no printing: the cheapest printing in the store first (ties
    // and unpriced printings by the standard ranking), or just the standard ranking.
    const unnamedOrder =
      options.unnamedPrinting === "cheapest"
        ? sql`np.usd_cents asc nulls last, ${STANDARD_FIRST}`
        : STANDARD_FIRST;

    const rows = await db.execute<{
      idx: number;
      oracle_id: string;
      id: string;
      finish: string;
      named: boolean;
    }>(sql`
      with wanted as (
        select idx, name, lower_name, set_code, collector_number
          from unnest(
            ${sql.param(indices)}::int[],
            ${sql.param(names)}::text[],
            ${sql.param(lowerNames)}::text[],
            ${sql.param(setCodes)}::text[],
            ${sql.param(collectorNumbers)}::text[]
          ) as input(idx, name, lower_name, set_code, collector_number)
      ),
      distinct_names as (
        select distinct lower_name from wanted
      ),
      matched_printings as (
        select dn.lower_name, true as exact_name, p.*
          from distinct_names dn
          join printings p on lower(p.name) = dn.lower_name
        union all
        select dn.lower_name, false as exact_name, p.*
          from distinct_names dn
          join printings p
            on p.name like '% // %'
           and lower(split_part(p.name, ' // ', 1)) = dn.lower_name
      ),
      owned_rows as (
        select c.*
          from ${owned} c
         where c.printing_id in (select id from matched_printings)
      )${cheapestCte},
      -- The printing the line names: set and number, or just the set.
      named as (
        select distinct on (w.idx) w.idx, p.id
          from wanted w
          join matched_printings p on p.lower_name = w.lower_name and p.set_code = w.set_code
          join card_sets s on s.code = p.set_code
         order by w.idx, p.exact_name desc, (p.collector_number = w.collector_number) desc,
                  s.release_date desc, p.id
      ),
      -- Otherwise your most special copy (design doc 23, section 14).
      special as (
        select distinct on (w.idx) w.idx, c.printing_id as id
          from wanted w
          join matched_printings p on p.lower_name = w.lower_name
          join owned_rows c on c.printing_id = p.id
         where not exists (select 1 from named n where n.idx = w.idx)
         order by w.idx, p.exact_name desc, ${MOST_SPECIAL_FIRST}
      ),
      -- Otherwise the card's standard printing (design doc 24, rule 2), or its cheapest.
      standard as (
        select distinct on (w.idx) w.idx, p.id
          from wanted w
          join matched_printings p on p.lower_name = w.lower_name
          join card_sets s on s.code = p.set_code
          ${cheapestJoin}
         where not exists (select 1 from named n where n.idx = w.idx)
           and not exists (select 1 from special sp where sp.idx = w.idx)
         order by w.idx, p.exact_name desc, ${unnamedOrder}
      ),
      chosen as (
        select w.idx,
               coalesce(n.id, sp.id, st.id) as id,
               (n.id is not null) as named
          from wanted w
          left join named n on n.idx = w.idx
          left join special sp on sp.idx = w.idx
          left join standard st on st.idx = w.idx
         where coalesce(n.id, sp.id, st.id) is not null
      )
      select chosen.idx, p.oracle_id, p.id, chosen.named,
             coalesce(
               -- your most special copy of the chosen printing, then its usual finish
               (select c.finish from owned_rows c where c.printing_id = p.id
                 order by ${MOST_SPECIAL_FIRST} limit 1),
               case when 'nonfoil' = any(p.finishes) then 'nonfoil' else p.finishes[1] end
             ) as finish
        from chosen
        join printings p on p.id = chosen.id
    `);

    const found = new Map<number, ResolvedCard>();
    for (const row of rows.rows) {
      found.set(Number(row.idx), {
        oracleId: row.oracle_id,
        printingId: PrintingId.of(row.id),
        finish: FinishSchema.parse(row.finish),
        namedPrinting: row.named,
      });
    }
    return found;
  }

  async function oracleIdsOf(printingIds: readonly PrintingId[]): Promise<Map<PrintingId, string>> {
    if (printingIds.length === 0) return new Map();
    const rows = await db.execute<{ id: string; oracle_id: string }>(sql`
      select id, oracle_id from printings where id = any(${sql.param([...new Set(printingIds)])}::text[])
    `);
    return new Map(rows.rows.map((row) => [PrintingId.of(row.id), row.oracle_id]));
  }

  async function printingFacts(printingId: PrintingId): Promise<PrintingFacts | null> {
    const [row] = (
      await db.execute<{ oracle_id: string; finishes: Finish[] }>(
        sql`select oracle_id, finishes from printings where id = ${printingId}`,
      )
    ).rows;
    return row === undefined ? null : { oracleId: row.oracle_id, finishes: row.finishes };
  }

  async function existingOracleIds(oracleIds: readonly string[]): Promise<Set<string>> {
    if (oracleIds.length === 0) return new Set();
    const rows = await db.execute<{ oracle_id: string }>(sql`
      select distinct oracle_id from printings where oracle_id = any(${sql.param([...new Set(oracleIds)])}::text[])
    `);
    return new Set(rows.rows.map((row) => row.oracle_id));
  }

  async function existingPrintings(printingIds: readonly PrintingId[]): Promise<Set<PrintingId>> {
    if (printingIds.length === 0) return new Set();
    const rows = await db.execute<{ id: string }>(sql`
      select id from printings where id = any(${sql.param([...new Set(printingIds)])}::text[])
    `);
    return new Set(rows.rows.map((row) => PrintingId.of(row.id)));
  }

  return {
    exists,
    printingFacts,
    resolve,
    oracleIdsOf,
    existingOracleIds,
    existingPrintings,
  };
}
