import { sql } from "drizzle-orm";
import { z } from "zod";
import { type DbExecutor } from "@/shared/db";
import { UserId } from "@/shared/kernel";
import { COLORS, ColorSchema, type ManaColor } from "@/shared/mtg";
import { isBracket, type Bracket } from "../domain/brackets";
import { DeckOrigin, FORMATS, VISIBILITIES, type Format, type Visibility } from "../domain/deck";
import type { DeckSource } from "../domain/deck-view";
import type { CardRules } from "../domain/rules";
import { ownedCopies, STANDARD_FIRST } from "./owned";

// Read models for the deck screens (design doc 09, section 8; design doc 75). Ownership is counted
// by oracle card across every printing and finish (ADR 0011); basic lands never count as short (rule 1).

const IS_BASIC_LAND = sql`p.type_line ~ '^Basic\\y.*\\yLand\\y'`;

export type DeckFolderSummary = Readonly<{
  id: number;
  name: string;
}>;

export type DeckCommanderSummary = Readonly<{
  name: string;
  printingId: string;
}>;

const CommandersSchema = z.array(
  z.object({
    name: z.string(),
    printingId: z.string(),
  }),
);

export type DeckSummary = Readonly<{
  id: number;
  name: string;
  format: Format;
  cards: number;
  short: number; // copies needed beyond what the player owns
  updatedAt: string;
  /** Set when the app made the deck: a finished draft (design doc 17). */
  origin: DeckOrigin | null;
  /** Whether the playgroup can see it (design doc 21). */
  visibility: Visibility;
  /** "Use my real cards" (design doc 16). */
  usesRealCards: boolean;
  /** Strict ownership (design doc 81): copies used in other active decks don't count here. */
  strictOwnership: boolean;
  /** Target Commander bracket (1–5), or null (design doc 31). */
  targetBracket: Bracket | null;
  /** Player-owned folder id, or null if unfiled (design doc 75). */
  folderId: number | null;
  /** Freeform deck organization tags (design doc 75). */
  tags: readonly string[];
  pinned: boolean;
  archived: boolean;
  commanders: readonly DeckCommanderSummary[];
  /** Canonical WUBRG color identity (empty for colorless or empty decks). */
  colorIdentity: readonly ManaColor[];
}>;

/** A player's deck folders, ordered alphabetically (case-insensitive). */
export async function foldersFor(db: DbExecutor, userId: UserId): Promise<DeckFolderSummary[]> {
  const rows = await db.execute<{ id: number; name: string }>(sql`
    select id, name
      from deck_folders
     where owner_id = ${userId}
     order by lower(name), id
  `);
  return rows.rows.map((row) => ({ id: Number(row.id), name: row.name }));
}

function sortColorsWubrg(rawColors: readonly string[] | null): ManaColor[] {
  if (rawColors === null || rawColors.length === 0) return [];
  const present = new Set(rawColors);
  return COLORS.filter((color) => present.has(color));
}

/** A player's decks, most recently changed first, with how many cards each is short. */
export async function decksFor(db: DbExecutor, userId: UserId): Promise<DeckSummary[]> {
  const rows = await db.execute<{
    id: number;
    name: string;
    format: string;
    cards: number;
    short: number;
    updated_at: Date;
    origin: string | null;
    visibility: string;
    uses_real_cards: boolean;
    strict_ownership: boolean;
    target_bracket: number | null;
    folder_id: number | null;
    tags: string[] | null;
    pinned: boolean;
    archived: boolean;
    commanders: unknown;
    commander_colors: string[] | null;
    deck_colors: string[] | null;
  }>(sql`
    with needs as (
      select e.deck_id, e.oracle_id, sum(e.quantity) as quantity
        from deck_entries e join decks d on d.id = e.deck_id
       where d.owner_id = ${userId} and e.board <> 'maybe'
       group by e.deck_id, e.oracle_id
    ),
    needed_oracles as (
      select distinct oracle_id from needs
    ),
    oracle_facts as (
      -- Both basic-land status and color_identity are oracle-level facts, identical across
      -- printings of the same oracle_id; a single LIMIT 1 lookup hits printings_oracle_facts_idx.
      select no.oracle_id,
             coalesce(rep.is_basic, false) as is_basic,
             coalesce(rep.color_identity, '{}'::text[]) as color_identity
        from needed_oracles no
        left join lateral (
          select (${IS_BASIC_LAND}) as is_basic,
                 p.color_identity
            from printings p
           where p.oracle_id = no.oracle_id
           limit 1
        ) rep on true
    ),
    owned as (
      -- Join from the player's owned copies via printings(id) instead of expanding needed_oracles
      -- across every printing in the catalog.
      select p.oracle_id,
             sum(c.quantity) filter (where not c.is_real) as game,
             sum(c.quantity) filter (where c.is_real) as real
        from ${ownedCopies(userId, sql`true`)} c join printings p on p.id = c.printing_id
       group by p.oracle_id
    ),
    active_demand as (
      -- Combined demand across non-archived decks, for strict ownership mode (design doc 81).
      select n.oracle_id, sum(n.quantity)::int as total_active
        from needs n
        join decks d on d.id = n.deck_id
       where not d.archived
       group by n.oracle_id
    ),
    deck_totals as (
      select n.deck_id,
             sum(n.quantity)::int as cards,
             -- Real copies count only in decks with the switch on (design doc 16, rule 2).
             -- In strict ownership mode (design doc 81), copies used by other active decks are excluded.
             coalesce(sum(
               case when f.is_basic then 0
                    else greatest(
                      0,
                      n.quantity - greatest(
                        0,
                        coalesce(o.game, 0)
                          + case when d.uses_real_cards then coalesce(o.real, 0) else 0 end
                          - case when d.strict_ownership then
                              greatest(0, coalesce(ad.total_active, 0) - case when d.archived then 0 else n.quantity end)
                            else 0 end
                      )
                    )
               end
             ), 0)::int as short
        from needs n
        join decks d on d.id = n.deck_id
        left join owned o on o.oracle_id = n.oracle_id
        left join active_demand ad on ad.oracle_id = n.oracle_id
        left join oracle_facts f on f.oracle_id = n.oracle_id
       group by n.deck_id
    ),
    deck_colors as (
      select n.deck_id, array_agg(distinct color) as colors
        from needs n
        join oracle_facts f on f.oracle_id = n.oracle_id
        cross join unnest(f.color_identity) as color
       group by n.deck_id
    ),
    commander_rows as (
      select e.deck_id, shown.name, shown.id as printing_id, f.color_identity
        from deck_entries e
        join decks d on d.id = e.deck_id
        left join oracle_facts f on f.oracle_id = e.oracle_id
        left join lateral (
          select p.id
            from printings p join card_sets s on s.code = p.set_code
           where e.printing_id is null and p.oracle_id = e.oracle_id
           order by ${STANDARD_FIRST}
           limit 1
        ) standard_printing on true
        join printings shown on shown.id = coalesce(e.printing_id, standard_printing.id)
       where d.owner_id = ${userId} and e.board = 'commander'
    ),
    commander_summaries as (
      select cr.deck_id,
             json_agg(
               json_build_object('name', cr.name, 'printingId', cr.printing_id)
               order by cr.name
             ) as commanders
        from commander_rows cr
       group by cr.deck_id
    ),
    commander_colors as (
      select cr.deck_id, array_agg(distinct color) as colors
        from commander_rows cr
        cross join unnest(coalesce(cr.color_identity, '{}'::text[])) as color
       group by cr.deck_id
    )
    select d.id, d.name, d.format, d.updated_at, d.origin, d.visibility, d.uses_real_cards,
           d.strict_ownership, d.target_bracket, d.folder_id, d.tags, d.pinned, d.archived,
           coalesce(t.cards, 0)::int as cards,
           coalesce(t.short, 0)::int as short,
           cs.commanders,
           cc.colors as commander_colors,
           dc.colors as deck_colors
      from decks d
      left join deck_totals t on t.deck_id = d.id
      left join commander_summaries cs on cs.deck_id = d.id
      left join commander_colors cc on cc.deck_id = d.id
      left join deck_colors dc on dc.deck_id = d.id
     where d.owner_id = ${userId}
     order by d.updated_at desc, d.id desc
  `);
  return rows.rows.map((row) => {
    const commanders = CommandersSchema.parse(row.commanders ?? []);
    const rawColors = commanders.length > 0 ? row.commander_colors : row.deck_colors;
    return {
      id: Number(row.id),
      name: row.name,
      format: z.enum(FORMATS).parse(row.format),
      cards: row.cards,
      short: row.short,
      updatedAt: new Date(row.updated_at).toISOString(),
      origin: DeckOrigin.parse(row.origin),
      visibility: z.enum(VISIBILITIES).parse(row.visibility),
      usesRealCards: row.uses_real_cards,
      strictOwnership: row.strict_ownership,
      targetBracket:
        row.target_bracket !== null && isBracket(row.target_bracket) ? row.target_bracket : null,
      folderId: row.folder_id === null ? null : Number(row.folder_id),
      tags: row.tags ?? [],
      pinned: row.pinned,
      archived: row.archived,
      commanders,
      colorIdentity: sortColorsWubrg(rawColors),
    };
  });
}

export type DeckRef = Readonly<{ id: number; name: string; quantity: number }>;

/**
 * For each printing, the player's decks that use its card (any printing of it counts: decks go by
 * oracle card). Lets the collection say where a copy is, so you know which deck to pull it from.
 */
export async function decksUsing(
  db: DbExecutor,
  userId: UserId,
  printingIds: readonly string[],
): Promise<Map<string, DeckRef[]>> {
  if (printingIds.length === 0) return new Map();
  const rows = await db.execute<{
    printing_id: string;
    deck_id: number;
    name: string;
    quantity: number;
  }>(sql`
    select p.id as printing_id, d.id as deck_id, d.name, sum(e.quantity)::int as quantity
      from printings p
      join deck_entries e on e.oracle_id = p.oracle_id and e.board <> 'maybe'
      join decks d on d.id = e.deck_id and d.owner_id = ${userId}
     where p.id = any(${sql.param([...new Set(printingIds)])}::text[])
     group by p.id, d.id, d.name
     order by d.name
  `);
  const found = new Map<string, DeckRef[]>();
  for (const row of rows.rows) {
    found.set(row.printing_id, [
      ...(found.get(row.printing_id) ?? []),
      { id: Number(row.deck_id), name: row.name, quantity: row.quantity },
    ]);
  }
  return found;
}

/** Saved research sources for one of the player's decks, newest first. */
export async function listDeckSources(
  db: DbExecutor,
  userId: UserId,
  deckId: number,
): Promise<DeckSource[] | null> {
  const [owned] = (
    await db.execute<{ id: number }>(
      sql`select id from decks where id = ${deckId} and owner_id = ${userId}`,
    )
  ).rows;
  if (owned === undefined) return null;

  const rows = await db.execute<{
    id: number;
    url: string;
    title: string;
    used_for: string;
    added_at: Date;
  }>(sql`
    select id, url, title, used_for, added_at
      from deck_sources
     where deck_id = ${deckId}
     order by added_at desc, id desc
  `);

  return rows.rows.map((r) => ({
    id: Number(r.id),
    url: r.url,
    title: r.title,
    usedFor: r.used_for,
    addedAt: new Date(r.added_at).toISOString(),
  }));
}

/** Adds a research source to one of the player's decks and returns all saved sources. */
export async function addDeckSource(
  db: DbExecutor,
  userId: UserId,
  deckId: number,
  source: { url: string; title: string; usedFor: string },
  at: Date,
): Promise<DeckSource[] | null> {
  const [owned] = (
    await db.execute<{ id: number }>(
      sql`select id from decks where id = ${deckId} and owner_id = ${userId}`,
    )
  ).rows;
  if (owned === undefined) return null;

  await db.execute(sql`
    insert into deck_sources (deck_id, url, title, used_for, added_at)
    values (${deckId}, ${source.url}, ${source.title}, ${source.usedFor}, ${at})
  `);

  return listDeckSources(db, userId, deckId);
}

/** One precon deck list's commanders, as the deck rules see them (for `check-commanders`). */
export type PreconCommanders = Readonly<{
  setCode: string;
  deckName: string;
  commanders: CardRules[];
}>;

/** Every deck list in the catalog that has a commander board, with its commanders' rules facts. */
export async function preconCommanders(db: DbExecutor): Promise<PreconCommanders[]> {
  const rows = await db.execute<{
    set_code: string;
    deck_name: string;
    name: string;
    type_line: string;
    face_text: string;
    has_power_toughness: boolean;
    color_identity: string[];
    legalities: Record<string, string> | null;
  }>(sql`
    select d.set_code, d.name as deck_name, p.name, p.type_line,
           coalesce((select string_agg(f->>'text', ' ') from jsonb_array_elements(p.faces) f), '') as face_text,
           exists (select 1 from jsonb_array_elements(p.faces) f
                    where f->>'power' is not null and f->>'toughness' is not null) as has_power_toughness,
           p.color_identity, p.legalities
      from deck_lists d
      cross join jsonb_array_elements(d.cards) as card
      join printings p on p.id = card->>'printingId'
     where card->>'board' = 'commander'
     order by d.set_code, d.name, p.name
  `);
  const byDeck = new Map<string, PreconCommanders>();
  for (const row of rows.rows) {
    const key = `${row.set_code}/${row.deck_name}`;
    const deck = byDeck.get(key) ?? {
      setCode: row.set_code,
      deckName: row.deck_name,
      commanders: [],
    };
    deck.commanders.push({
      name: row.name,
      typeLine: row.type_line,
      text: row.face_text,
      colorIdentity: row.color_identity.map((color) => ColorSchema.parse(color)),
      legalities: row.legalities ?? {},
      isBasicLand: false,
      hasPowerToughness: row.has_power_toughness,
    });
    byDeck.set(key, deck);
  }
  return [...byDeck.values()];
}
