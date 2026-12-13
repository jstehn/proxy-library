import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Actor } from "@/modules/accounts";
import { type DbExecutor, latestPricesByFinish } from "@/shared/db";
import {
  type CollectionExportRow,
  type CollectionFilter,
  type CollectionPage,
  type CollectionRow,
  type CopiesSource,
  type OwnedPrintingCopy,
  emptyCollectionPage,
  readCollectionExport,
  readCollectionPage,
  readCopiesOf,
  readOwnedByOracle,
  readOwnedByOracles,
} from "@/modules/collection/copies";
import { assertNever, type UserId } from "@/shared/kernel";
import { type Finish } from "@/shared/mtg";
import { realCollectionSettings, realProductPulls, realProducts } from "../infrastructure/schema";
import { authUsers } from "../../../accounts/infrastructure/schema";
import { sealedProducts } from "../../../catalog/cards/infrastructure/schema";

// Read models for the real collection's screens (design doc 16, section 7; ADR 0006). Listing,
// filtering and exporting are shared with the game collection (copies-sql.ts);
// this file says where the real copies live. A real row has no acquisitions: it was added once and
// changes in place.

export type RealCollectionFilter = CollectionFilter;
export type RealCollectionRow = CollectionRow;
export type RealCollectionPage = CollectionPage;

const REAL_COPIES: CopiesSource = {
  table: sql`real_cards`,
  newestArrival: sql`c.added_at`,
  firstArrival: sql`c.added_at`,
  lastArrival: sql`c.updated_at`,
  location: sql`c.location`,
};

/**
 * Rule 5, in SQL (design doc 67, F1): a real collection is visible to its owner, and to everyone
 * else only while the owner shares it. Every read of someone's real collection carries this.
 */
function visibleTo(actor: Actor, ownerId: UserId): SQL {
  return sql`(${ownerId} = ${actor.userId} or exists (
    select 1 from real_collection_settings shared
     where shared.user_id = ${ownerId} and shared.is_shared))`;
}

async function mayView(db: DbExecutor, actor: Actor, ownerId: UserId): Promise<boolean> {
  const rows = await db.execute<{ visible: boolean }>(
    sql`select ${visibleTo(actor, ownerId)} as visible`,
  );
  return rows.rows[0]?.visible === true;
}

/**
 * One page of `ownerId`'s real collection, with the game collection's filters and sections (kind
 * S): your own, or another player's while they share it; otherwise an empty page.
 */
export async function page(
  db: DbExecutor,
  actor: Actor,
  ownerId: UserId,
  filter: RealCollectionFilter,
): Promise<RealCollectionPage> {
  if (!(await mayView(db, actor, ownerId))) return emptyCollectionPage();
  return readCollectionPage(db, ownerId, REAL_COPIES, filter);
}

/** How many copies of one printing the actor owns for real, per finish (the card page's box). */
export function copiesOf(
  db: DbExecutor,
  actor: Actor,
  printingId: string,
): Promise<Partial<Record<Finish, number>>> {
  return readCopiesOf(db, actor.userId, REAL_COPIES, printingId);
}

/** Physical binder/box location of one printing the actor owns for real, per finish (design doc 81). */
export async function locationsOf(
  db: DbExecutor,
  actor: Actor,
  printingId: string,
): Promise<Partial<Record<Finish, string | null>>> {
  const rows = await db.execute<{ finish: Finish; location: string | null }>(sql`
    select c.finish, c.location
      from real_cards c
     where c.user_id = ${actor.userId} and c.printing_id = ${printingId}
  `);
  const byFinish: Partial<Record<Finish, string | null>> = {};
  for (const row of rows.rows) byFinish[row.finish] = row.location;
  return byFinish;
}

/** Distinct non-null binder/box locations per printing id for the actor's real copies. */
export async function locationsByPrinting(
  db: DbExecutor,
  actor: Actor,
  printingIds: readonly string[],
): Promise<Map<string, string[]>> {
  if (printingIds.length === 0) return new Map();
  const rows = await db.execute<{ printing_id: string; locations: string[] }>(sql`
    select c.printing_id,
           array_agg(distinct c.location order by c.location) as locations
      from real_cards c
     where c.user_id = ${actor.userId}
       and c.location is not null
       and c.printing_id = any(${sql.param([...new Set(printingIds)])}::text[])
     group by c.printing_id
  `);
  return new Map(rows.rows.map((row) => [row.printing_id, row.locations]));
}

/** Distinct non-null binder/box locations per oracle id for the actor's real copies. */
export async function locationsByOracle(
  db: DbExecutor,
  actor: Actor,
  oracleIds: readonly string[],
): Promise<Map<string, string[]>> {
  if (oracleIds.length === 0) return new Map();
  const rows = await db.execute<{ oracle_id: string; locations: string[] }>(sql`
    select p.oracle_id,
           array_agg(distinct c.location order by c.location) as locations
      from real_cards c
      join printings p on p.id = c.printing_id
     where c.user_id = ${actor.userId}
       and c.location is not null
       and p.oracle_id = any(${sql.param([...new Set(oracleIds)])}::text[])
     group by p.oracle_id
  `);
  return new Map(rows.rows.map((row) => [row.oracle_id, row.locations]));
}

/** Every real card the actor has, for exporting, in set and number order. */
export function exportRows(db: DbExecutor, actor: Actor): Promise<CollectionExportRow[]> {
  return readCollectionExport(db, actor.userId, REAL_COPIES);
}

/** Rule 5: whether the actor lets the others see their real collection (off by default). */
export async function isShared(db: DbExecutor, actor: Actor): Promise<boolean> {
  const [row] = await db
    .select({ isShared: realCollectionSettings.isShared })
    .from(realCollectionSettings)
    .where(eq(realCollectionSettings.userId, actor.userId));
  return row?.isShared ?? false;
}

/** A player who lets the others see their real collection (rule 5). */
export type SharedRealCollection = Readonly<{ userId: string; displayName: string }>;

/** Every player sharing their real collection, by name. */
export async function shared(db: DbExecutor): Promise<SharedRealCollection[]> {
  const rows = await db
    .select({ userId: realCollectionSettings.userId, displayName: authUsers.name })
    .from(realCollectionSettings)
    .innerJoin(authUsers, eq(authUsers.id, realCollectionSettings.userId))
    .where(eq(realCollectionSettings.isShared, true))
    .orderBy(authUsers.name);
  return rows;
}

/** Aggregated booster count inside a real product, for display in product lists. */
export type RealProductBooster = Readonly<{
  setCode: string;
  boosterType: string;
  count: number;
}>;

/** A product the player owns for real, as the Real tab lists it. */
export type RealProductRow = Readonly<{
  id: number;
  productId: string;
  name: string;
  setCode: string;
  addedAt: string;
  /** Boosters inside this product, aggregated by set and type. */
  boosters: readonly RealProductBooster[];
  /** Total copies recorded as pulled from this product's boosters. */
  recordedPullCount: number;
}>;

type RawProductContent =
  | Readonly<{ kind: "pack"; setCode: string; boosterType: string }>
  | Readonly<{ kind: "sealed"; productId: string; count: number }>
  | Readonly<{ kind: "variable"; options: ReadonlyArray<readonly RawProductContent[]> }>
  | Readonly<{ kind: "card" | "deck" | "other" }>;

const RawProductContentSchema: z.ZodType<RawProductContent> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("pack"), setCode: z.string(), boosterType: z.string() }),
    z.object({
      kind: z.literal("sealed"),
      productId: z.string(),
      count: z.number().int().positive(),
    }),
    z.object({
      kind: z.literal("variable"),
      options: z.array(z.array(RawProductContentSchema)),
    }),
    z.object({ kind: z.literal("card") }),
    z.object({ kind: z.literal("deck") }),
    z.object({ kind: z.literal("other") }),
  ]),
);

const ChoicesSchema = z.array(z.number().int().nonnegative());

function nestedSealedIds(contents: readonly RawProductContent[]): string[] {
  const ids: string[] = [];
  function visit(node: RawProductContent): void {
    if (node.kind === "sealed") ids.push(node.productId);
    else if (node.kind === "variable") node.options.forEach((option) => option.forEach(visit));
  }
  contents.forEach(visit);
  return ids;
}

function summarizeBoosters(
  contents: readonly RawProductContent[],
  nestedById: ReadonlyMap<string, readonly RawProductContent[]>,
  choices: readonly number[],
): RealProductBooster[] {
  const byKey = new Map<string, RealProductBooster>();
  let choicesUsed = 0;

  function visit(node: RawProductContent): void {
    switch (node.kind) {
      case "pack": {
        const key = `${node.setCode}/${node.boosterType}`;
        const existing = byKey.get(key);
        byKey.set(key, {
          setCode: node.setCode,
          boosterType: node.boosterType,
          count: (existing?.count ?? 0) + 1,
        });
        return;
      }
      case "sealed": {
        const nested = nestedById.get(node.productId);
        if (nested === undefined) return;
        for (let copy = 0; copy < node.count; copy++) nested.forEach(visit);
        return;
      }
      case "variable": {
        const chosen = choices[choicesUsed++];
        const option = chosen === undefined ? undefined : node.options[chosen];
        if (option !== undefined) option.forEach(visit);
        return;
      }
      case "card":
      case "deck":
      case "other":
        return;
      default:
        return assertNever(node);
    }
  }

  contents.forEach(visit);
  return [...byKey.values()];
}

async function loadNestedContents(
  db: DbExecutor,
  initialContents: ReadonlyArray<readonly RawProductContent[]>,
): Promise<Map<string, readonly RawProductContent[]>> {
  const byId = new Map<string, readonly RawProductContent[]>();
  let frontier = initialContents;
  for (let depth = 0; depth < 8 && frontier.length > 0; depth++) {
    const missingIds = [
      ...new Set(frontier.flatMap(nestedSealedIds).filter((id) => !byId.has(id))),
    ];
    if (missingIds.length === 0) break;
    const rows = await db
      .select({ id: sealedProducts.id, contents: sealedProducts.contents })
      .from(sealedProducts)
      .where(inArray(sealedProducts.id, missingIds));
    const nextFrontier: Array<readonly RawProductContent[]> = [];
    for (const row of rows) {
      const parsed = z.array(RawProductContentSchema).parse(row.contents);
      byId.set(row.id, parsed);
      nextFrontier.push(parsed);
    }
    frontier = nextFrontier;
  }
  return byId;
}

/** `ownerId`'s real products, newest first (kind S: the owner, or anyone while they share). */
export async function productsOf(
  db: DbExecutor,
  actor: Actor,
  ownerId: UserId,
): Promise<RealProductRow[]> {
  const rows = await db
    .select({
      id: realProducts.id,
      productId: realProducts.productId,
      name: sealedProducts.name,
      setCode: sealedProducts.setCode,
      contents: sealedProducts.contents,
      choices: realProducts.choices,
      addedAt: realProducts.addedAt,
    })
    .from(realProducts)
    .innerJoin(sealedProducts, eq(sealedProducts.id, realProducts.productId))
    .where(and(eq(realProducts.userId, ownerId), visibleTo(actor, ownerId)))
    .orderBy(desc(realProducts.addedAt), desc(realProducts.id));
  if (rows.length === 0) return [];

  const parsedRows = rows.map((row) => ({
    ...row,
    parsedContents: z.array(RawProductContentSchema).parse(row.contents),
    parsedChoices: ChoicesSchema.parse(row.choices),
  }));
  const [nestedContents, pullCounts] = await Promise.all([
    loadNestedContents(
      db,
      parsedRows.map((row) => row.parsedContents),
    ),
    db
      .select({
        realProductId: realProductPulls.realProductId,
        total: sql<number>`coalesce(sum(${realProductPulls.quantity}), 0)::int`,
      })
      .from(realProductPulls)
      .where(
        inArray(
          realProductPulls.realProductId,
          parsedRows.map((row) => row.id),
        ),
      )
      .groupBy(realProductPulls.realProductId),
  ]);
  const pullsByProduct = new Map(pullCounts.map((row) => [row.realProductId, row.total]));

  return parsedRows.map((row) => ({
    id: row.id,
    productId: row.productId,
    name: row.name,
    setCode: row.setCode,
    addedAt: row.addedAt.toISOString(),
    boosters: summarizeBoosters(row.parsedContents, nestedContents, row.parsedChoices),
    recordedPullCount: pullsByProduct.get(row.id) ?? 0,
  }));
}

/** One real product owned by the actor, or null if not found / not owned. */
export async function productOf(
  db: DbExecutor,
  actor: Actor,
  realProductId: number,
): Promise<RealProductRow | null> {
  const products = await productsOf(db, actor, actor.userId);
  return products.find((product) => product.id === realProductId) ?? null;
}

/** How many copies of each product the actor owns for real (the store page's "You own 1"). */
export async function productCounts(
  db: DbExecutor,
  actor: Actor,
  productIds: readonly string[],
): Promise<Map<string, number>> {
  if (productIds.length === 0) return new Map();
  const rows = await db
    .select({ productId: realProducts.productId, count: sql<number>`count(*)::int` })
    .from(realProducts)
    .where(
      and(eq(realProducts.userId, actor.userId), inArray(realProducts.productId, [...productIds])),
    )
    .groupBy(realProducts.productId);
  return new Map(rows.map((row) => [row.productId, row.count]));
}

/** The sets `ownerId`'s real cards are from, newest first, for the Real tab's set filter (kind S). */
export async function sets(
  db: DbExecutor,
  actor: Actor,
  ownerId: UserId,
): Promise<Array<{ code: string; name: string }>> {
  const rows = await db.execute<{ code: string; name: string }>(sql`
    select s.code, s.name from card_sets s
     where exists (select 1 from real_cards c join printings p on p.id = c.printing_id
                    where c.user_id = ${ownerId} and p.set_code = s.code)
       and ${visibleTo(actor, ownerId)}
     order by s.release_date desc, s.code
  `);
  return rows.rows;
}

/** One printing a preview line could be changed to (the printing menu). */
export type PrintingChoice = Readonly<{
  printingId: string;
  name: string;
  setCode: string;
  setName: string;
  collectorNumber: string;
  variantLabel: string;
  finishes: Finish[];
  /** Latest nonfoil-or-first-finish price, for the preview's value column. */
  prices: Partial<Record<Finish, number>>;
}>;

/** Every printing of these cards, newest first, for the import preview's printing menus. */
export async function printingChoices(
  db: DbExecutor,
  oracleIds: readonly string[],
): Promise<Map<string, PrintingChoice[]>> {
  if (oracleIds.length === 0) return new Map();
  const rows = await db.execute<{
    oracle_id: string;
    id: string;
    name: string;
    set_code: string;
    set_name: string;
    collector_number: string;
    variant_label: string;
    finishes: Finish[];
    prices: Partial<Record<Finish, number>> | null;
  }>(sql`
    select p.oracle_id, p.id, p.name, p.set_code, s.name as set_name, p.collector_number,
           p.variant_label, p.finishes,
           ${latestPricesByFinish("p.id")} as prices
      from printings p join card_sets s on s.code = p.set_code
     where p.oracle_id = any(${sql.param([...new Set(oracleIds)])}::text[])
     order by s.release_date desc, p.set_code,
              nullif(regexp_replace(p.collector_number, '\\D', '', 'g'), '')::int nulls last, p.collector_number
  `);
  const choices = new Map<string, PrintingChoice[]>();
  for (const row of rows.rows) {
    const choice: PrintingChoice = {
      printingId: row.id,
      name: row.name,
      setCode: row.set_code,
      setName: row.set_name,
      collectorNumber: row.collector_number,
      variantLabel: row.variant_label,
      finishes: row.finishes,
      prices: row.prices ?? {},
    };
    choices.set(row.oracle_id, [...(choices.get(row.oracle_id) ?? []), choice]);
  }
  return choices;
}

/** Every copy of a card (any printing) the actor owns in their real collection. */
export function ownedByOracle(
  db: DbExecutor,
  actor: Actor,
  oracleId: string,
): Promise<OwnedPrintingCopy[]> {
  return readOwnedByOracle(db, actor.userId, REAL_COPIES, oracleId);
}

/** Every copy of many cards (any printing) the actor owns in their real collection. */
export function ownedByOracles(
  db: DbExecutor,
  actor: Actor,
  oracleIds: readonly string[],
): Promise<Map<string, OwnedPrintingCopy[]>> {
  return readOwnedByOracles(db, actor.userId, REAL_COPIES, oracleIds);
}

/** Every printing of the same card as this one, for moving real copies between printings. */
export async function printingsOfSameCard(
  db: DbExecutor,
  printingId: string,
): Promise<PrintingChoice[]> {
  const [row] = (
    await db.execute<{ oracle_id: string }>(
      sql`select oracle_id from printings where id = ${printingId}`,
    )
  ).rows;
  if (row === undefined) return [];
  return (await printingChoices(db, [row.oracle_id])).get(row.oracle_id) ?? [];
}
