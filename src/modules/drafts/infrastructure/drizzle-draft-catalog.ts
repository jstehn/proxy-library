import { and, eq, sql } from "drizzle-orm";
import { type Color, PrintingId, type SetCode } from "@/modules/catalog";
import { boosterConfigs, cardSets } from "@/modules/catalog/cards/infrastructure/schema";
import { packMsrp } from "@/modules/store";
import { type DbExecutor, nonfoilFirstPrice } from "@/shared/db";
import { Cents, type UserId } from "@/shared/kernel";
import { ColorSchema, FinishSchema, RaritySchema } from "@/shared/mtg";
import type { DraftCatalog } from "../application/ports";
import type { DraftCardFacts } from "../domain/auto-pick";
import type { OwnedBasic } from "../domain/basics";
import type { CubeList } from "../domain/draft";
import { limitedScore, MIN_GAMES_IN_HAND } from "../domain/limited-score";
import { DRAFTABLE_BOOSTER_TYPES } from "../domain/style";

const BASIC_COLORS: Readonly<Record<string, Color>> = {
  Plains: "W",
  Island: "U",
  Swamp: "B",
  Mountain: "R",
  Forest: "G",
};

/** Only known colors survive (Scryfall's produced_mana also has "C" for colorless). */
const colorsOf = (values: readonly string[]): Color[] =>
  values.flatMap((value) => {
    const parsed = ColorSchema.safeParse(value);
    return parsed.success ? [parsed.data] : [];
  });

export function drizzleDraftCatalog(db: DbExecutor): DraftCatalog {
  async function draftable(setCode: SetCode, boosterType: string) {
    if (!DRAFTABLE_BOOSTER_TYPES.includes(boosterType)) return null;
    const [row] = await db
      .select({ setName: cardSets.name })
      .from(boosterConfigs)
      .innerJoin(cardSets, eq(cardSets.code, boosterConfigs.setCode))
      .where(
        and(
          eq(boosterConfigs.setCode, setCode),
          eq(boosterConfigs.boosterType, boosterType),
          eq(cardSets.isEnabled, true),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async function setName(setCode: SetCode): Promise<string> {
    const [row] = await db
      .select({ name: cardSets.name })
      .from(cardSets)
      .where(eq(cardSets.code, setCode));
    return row?.name ?? setCode;
  }

  async function packPrice(setCode: SetCode, boosterType: string): Promise<Cents | null> {
    return packMsrp(db, setCode, boosterType);
  }

  async function cardFacts(printingIds: readonly PrintingId[], ratingsFrom: SetCode | null) {
    const facts = new Map<PrintingId, DraftCardFacts>();
    if (printingIds.length === 0) return facts;
    const rows = await db.execute<{
      id: string;
      name: string;
      rarity: string;
      colors: string[];
      mana_cost: string | null;
      mana_value: number;
      type_line: string;
      produced_mana: string[];
      price: number | null;
      games_in_hand: number | null;
      win_rate_in_hand: number | null;
      mean: number | null;
      deviation: number | null;
    }>(sql`
      with spreads as (
        -- Each set's average GIH WR and spread, over cards with enough games (design doc 77).
        select set_code, avg(win_rate_in_hand) as mean, stddev_pop(win_rate_in_hand) as deviation
          from limited_ratings
         where games_in_hand >= ${MIN_GAMES_IN_HAND}
         group by set_code
      )
      select p.id, p.name, p.rarity, p.colors, p.mana_cost, p.mana_value, p.type_line,
             p.produced_mana,
             -- The newest price, nonfoil first: auto-pick uses it only as a hint.
             ${nonfoilFirstPrice("p.id")} as price,
             r.games_in_hand, r.win_rate_in_hand, s.mean, s.deviation
        from printings p
        -- The draft's own set's rating; with no set (a cube), the set the card was most played in.
        left join lateral (
          select r.set_code, r.games_in_hand, r.win_rate_in_hand
            from limited_ratings r
           where r.oracle_id = p.oracle_id
             and (${ratingsFrom}::text is null or r.set_code = ${ratingsFrom})
           order by r.games_in_hand desc
           limit 1
        ) r on true
        left join spreads s on s.set_code = r.set_code
       where p.id = any(${sql.param([...printingIds])}::text[])
    `);
    for (const row of rows.rows) {
      const rarity = RaritySchema.safeParse(row.rarity);
      facts.set(PrintingId.of(row.id), {
        name: row.name,
        rarity: rarity.success ? rarity.data : "common",
        colors: colorsOf(row.colors),
        manaCost: row.mana_cost,
        manaValue: Number(row.mana_value),
        typeLine: row.type_line,
        producedMana: colorsOf(row.produced_mana),
        marketPrice: row.price === null ? null : Cents.of(Number(row.price)),
        limitedScore:
          row.games_in_hand === null || row.win_rate_in_hand === null
            ? null
            : limitedScore(
                {
                  gamesInHand: Number(row.games_in_hand),
                  winRateInHand: Number(row.win_rate_in_hand),
                },
                row.mean === null || row.deviation === null
                  ? undefined
                  : { mean: Number(row.mean), deviation: Number(row.deviation) },
              ),
      });
    }
    return facts;
  }

  async function basicLands(setCode: SetCode | null): Promise<Map<Color, PrintingId>> {
    const rows = await db.execute<{ name: string; id: string }>(sql`
      select distinct on (p.name) p.name, p.id
        from printings p
        join card_sets s on s.code = p.set_code
       where p.name in ('Plains', 'Island', 'Swamp', 'Mountain', 'Forest')
         and p.type_line ~ '^Basic\\y.*\\yLand\\y'
       -- This set's own basics first, then plain-frame ones from the newest set.
       order by p.name, (p.set_code is not distinct from ${setCode}) desc, p.is_full_art,
                s.release_date desc, p.id
    `);
    const lands = new Map<Color, PrintingId>();
    for (const row of rows.rows) {
      const color = BASIC_COLORS[row.name];
      if (color !== undefined) lands.set(color, PrintingId.of(row.id));
    }
    return lands;
  }

  async function ownedBasics(userId: UserId): Promise<Map<Color, OwnedBasic[]>> {
    const rows = await db.execute<{
      name: string;
      printing_id: string;
      finish: string;
      quantity: number;
    }>(sql`
      select p.name, c.printing_id, c.finish, c.quantity
        from collection_cards c
        join printings p on p.id = c.printing_id
       where c.user_id = ${userId} and c.quantity > 0
         and p.name in ('Plains', 'Island', 'Swamp', 'Mountain', 'Forest')
         and p.type_line ~ '^Basic\\y.*\\yLand\\y'
    `);
    const owned = new Map<Color, OwnedBasic[]>();
    for (const row of rows.rows) {
      const color = BASIC_COLORS[row.name];
      const finish = FinishSchema.safeParse(row.finish);
      if (color === undefined || !finish.success) continue;
      const list = owned.get(color) ?? [];
      list.push({
        printingId: PrintingId.of(row.printing_id),
        finish: finish.data,
        quantity: Number(row.quantity),
      });
      owned.set(color, list);
    }
    return owned;
  }

  async function cubeList(ownerId: UserId, deckId: number): Promise<CubeList | null> {
    const deck = await db.execute<{ name: string }>(
      sql`select name from decks where id = ${deckId} and owner_id = ${ownerId}`,
    );
    const name = deck.rows[0]?.name;
    if (name === undefined) return null;
    // A printing per copy: the line's own, or the newest printing of the card when it has none.
    const rows = await db.execute<{ printing_id: string; quantity: number }>(sql`
      select coalesce(e.printing_id, (
               select p.id from printings p
                 join card_sets s on s.code = p.set_code
                where p.oracle_id = e.oracle_id
                order by s.release_date desc, p.id limit 1)) as printing_id,
             e.quantity
        from deck_entries e
       where e.deck_id = ${deckId} and e.board in ('main', 'commander')
         and not exists (select 1 from printings p
                          where p.oracle_id = e.oracle_id
                            and p.type_line ~ '^Basic\\y.*\\yLand\\y')
       order by e.oracle_id
    `);
    const printings = rows.rows.flatMap((row) =>
      row.printing_id === null
        ? []
        : Array.from({ length: Number(row.quantity) }, () => PrintingId.of(row.printing_id)),
    );
    return { deckId, name, printings };
  }

  return { draftable, setName, packPrice, cardFacts, basicLands, ownedBasics, cubeList };
}
