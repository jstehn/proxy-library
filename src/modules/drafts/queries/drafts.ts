import { sql } from "drizzle-orm";
import type { Actor } from "@/modules/accounts";
import type { DbExecutor } from "@/shared/db";
import { Cents, type UserId } from "@/shared/kernel";
import { DRAFT_STYLE_NAMES, DRAFT_STYLES, DRAFTABLE_BOOSTER_TYPES } from "../domain/style";
import { CUBE_PACK_SIZE, cubeSeatsFor } from "../domain/draft";
import { MIN_GAMES_IN_HAND } from "../domain/limited-score";
import { AWAY_AFTER_SECONDS } from "../domain/timers";

// Read models for the draft screens (design doc 17, section 9). What a player may see is decided
// here: their own pack and picks, and only counts for everyone else (rule 13).

export type DraftStatusName = "lobby" | "drafting" | "dealing" | "finished" | "cancelled";

export type DraftSummary = Readonly<{
  id: number;
  /** Null for a cube draft; `setName` is then the cube's name. */
  setCode: string | null;
  setName: string;
  keyruneCode: string;
  boosterType: string;
  /** "booster" or "sealed" (design doc 77). */
  style: string;
  status: DraftStatusName;
  hostName: string;
  seats: number;
  maxSeats: number;
  entryFee: Cents;
  secondsPerPick: number | null;
  graceBudgetSeconds: number;
  shrinkingTimer: boolean;
  createdAt: string;
  finishedAt: string | null;
  youAreSeated: boolean;
  /** Your deck from this draft, once it's finished. */
  deckId: number | null;
}>;

type SummaryRow = {
  id: number;
  set_code: string | null;
  set_name: string;
  keyrune_code: string;
  booster_type: string;
  style: string;
  status: DraftStatusName;
  host_name: string;
  seats: number;
  max_seats: number;
  entry_fee_cents: number;
  seconds_per_pick: number | null;
  grace_budget_seconds: number;
  shrinking_timer: boolean;
  created_at: Date;
  finished_at: Date | null;
  seated: boolean;
  deck_id: number | null;
};

const SUMMARY_COLUMNS = (userId: UserId) => sql`
  d.id, d.set_code, coalesce(s.name, d.cube->>'name') as set_name,
  coalesce(s.keyrune_code, '') as keyrune_code, d.booster_type, d.style, d.status,
  h.name as host_name, d.max_seats, d.entry_fee_cents, d.seconds_per_pick,
  d.grace_budget_seconds, d.shrinking_timer, d.created_at,
  d.finished_at,
  (select count(*)::int from draft_seats x where x.draft_id = d.id) as seats,
  exists (select 1 from draft_seats x
           where x.draft_id = d.id and x.user_id = ${userId} and x.bot_number = 0) as seated,
  (select x.deck_id from draft_seats x
    where x.draft_id = d.id and x.user_id = ${userId} and x.bot_number = 0) as deck_id`;

function toSummary(row: SummaryRow): DraftSummary {
  return {
    id: Number(row.id),
    setCode: row.set_code,
    setName: row.set_name,
    keyruneCode: row.keyrune_code,
    boosterType: row.booster_type,
    style: row.style,
    status: row.status,
    hostName: row.host_name,
    seats: row.seats,
    maxSeats: row.max_seats,
    entryFee: Cents.of(Number(row.entry_fee_cents)),
    secondsPerPick: row.seconds_per_pick,
    graceBudgetSeconds: row.grace_budget_seconds,
    shrinkingTimer: row.shrinking_timer,
    createdAt: new Date(row.created_at).toISOString(),
    finishedAt: row.finished_at === null ? null : new Date(row.finished_at).toISOString(),
    youAreSeated: row.seated,
    deckId: row.deck_id === null ? null : Number(row.deck_id),
  };
}

export type DraftsOverview = Readonly<{
  /** Open lobbies anyone can join, and drafts running now (yours first). */
  open: DraftSummary[];
  /** Drafts you finished, newest first. */
  finished: DraftSummary[];
}>;

export async function overview(db: DbExecutor, actor: Actor): Promise<DraftsOverview> {
  const userId = actor.userId;
  const open = await db.execute<SummaryRow>(sql`
    select ${SUMMARY_COLUMNS(userId)}
      from drafts d
      left join card_sets s on s.code = d.set_code
      join auth_users h on h.id = d.host_id
     where d.status in ('lobby', 'drafting', 'dealing')
     order by seated desc, d.status = 'lobby' desc, d.created_at desc
  `);
  const finished = await db.execute<SummaryRow>(sql`
    select ${SUMMARY_COLUMNS(userId)}
      from drafts d
      left join card_sets s on s.code = d.set_code
      join auth_users h on h.id = d.host_id
     where d.status = 'finished'
       and exists (select 1 from draft_seats x
                    where x.draft_id = d.id and x.user_id = ${userId} and x.bot_number = 0)
     order by d.finished_at desc
     limit 20
  `);
  return { open: open.rows.map(toSummary), finished: finished.rows.map(toSummary) };
}

/** The lobby or draft you're seated at, for the header's reminder, or null. */
export async function activeDraftOf(
  db: DbExecutor,
  actor: Actor,
): Promise<{ id: number; status: DraftStatusName } | null> {
  const userId = actor.userId;
  const rows = await db.execute<{ id: number; status: DraftStatusName }>(sql`
    select d.id, d.status
      from draft_seats x join drafts d on d.id = x.draft_id
     where x.user_id = ${userId} and x.bot_number = 0 and x.is_active
     limit 1
  `);
  const row = rows.rows[0];
  return row === undefined ? null : { id: Number(row.id), status: row.status };
}

export type DraftableBooster = Readonly<{
  setCode: string;
  setName: string;
  keyruneCode: string;
  boosterType: string;
}>;

/**
 * Every enabled set's draft booster, newest set first: one per set, preferring the Play Booster,
 * then the Draft Booster, then an older set's only booster.
 */
export async function boosters(db: DbExecutor): Promise<DraftableBooster[]> {
  const rows = await db.execute<{
    set_code: string;
    set_name: string;
    keyrune_code: string;
    booster_type: string;
  }>(sql`
    select distinct on (s.release_date, s.code)
           s.code as set_code, s.name as set_name, s.keyrune_code, b.booster_type
      from booster_configs b
      join card_sets s on s.code = b.set_code
     where s.is_enabled
       and b.booster_type = any(${sql.param([...DRAFTABLE_BOOSTER_TYPES])}::text[])
     order by s.release_date desc, s.code,
              array_position(${sql.param([...DRAFTABLE_BOOSTER_TYPES])}::text[], b.booster_type)
  `);
  return rows.rows.map((row) => ({
    setCode: row.set_code,
    setName: row.set_name,
    keyruneCode: row.keyrune_code,
    boosterType: row.booster_type,
  }));
}

/**
 * A draft's version, for a browser that has just connected to the live updates. Drafts are open
 * to every signed-in player (design doc 67, F4), the same rule as `view`; the actor is the proof
 * that someone is signed in.
 */
export async function version(
  db: DbExecutor,
  actor: Actor,
  draftId: number,
): Promise<number | null> {
  const rows = await db.execute<{ version: number }>(
    sql`select version from drafts where id = ${draftId}`,
  );
  return rows.rows[0] === undefined ? null : Number(rows.rows[0].version);
}

export type SeatView = Readonly<{
  seatNumber: number;
  /** "Bot 1" for a bot. */
  name: string;
  /** A bot's number (it belongs to the host); null for a person. */
  botNumber: number | null;
  isHost: boolean;
  isYou: boolean;
  packSource: "entryFee" | "ownPacks";
  /** Packs waiting in front of this seat this round. */
  waiting: number;
  picks: number;
  deadline: string | null;
  away: boolean;
}>;

export type YourSeat = Readonly<{
  seatNumber: number;
  /** The basic lands dealt to you from the packs (rule 15). */
  basicsReceived: Array<Readonly<{ printingId: string; finish: string; quantity: number }>>;
  /** Cards your bots picked, which went to your collection (rule 16). */
  botPicks: number;
  deckId: number | null;
}>;

export type DraftView = Readonly<{
  id: number;
  /** Null for a cube draft; `setName` is then the cube's name. */
  setCode: string | null;
  setName: string;
  keyruneCode: string;
  boosterType: string;
  /** "booster" or "sealed" (design doc 77). */
  style: string;
  status: DraftStatusName;
  isHost: boolean;
  hostName: string;
  maxSeats: number;
  entryFee: Cents;
  secondsPerPick: number | null;
  graceBudgetSeconds: number;
  shrinkingTimer: boolean;
  round: number;
  packsPerPlayer: number;
  passDirection: "left" | "right";
  /** Bots and auto-pick rate this set's cards with 17Lands data: the page must say so (ADR 0032). */
  ratedBy17Lands: boolean;
  version: number;
  seats: SeatView[];
  /** Null when you're watching, not seated. */
  you: YourSeat | null;
}>;

/** One draft as the actor may see it at `now` (rule 13). */
export async function view(
  db: DbExecutor,
  actor: Actor,
  draftId: number,
  now: Date,
): Promise<DraftView | null> {
  const userId = actor.userId;
  const drafts = await db.execute<{
    id: number;
    set_code: string | null;
    set_name: string;
    keyrune_code: string;
    booster_type: string;
    status: DraftStatusName;
    host_id: string;
    host_name: string;
    max_seats: number;
    entry_fee_cents: number;
    seconds_per_pick: number | null;
    grace_budget_seconds: number;
    shrinking_timer: boolean;
    round: number;
    style: string;
    version: number;
    rated: boolean;
  }>(sql`
    select d.id, d.set_code, coalesce(s.name, d.cube->>'name') as set_name,
           coalesce(s.keyrune_code, '') as keyrune_code, d.booster_type, d.status,
           d.host_id, h.name as host_name, d.max_seats, d.entry_fee_cents, d.seconds_per_pick,
           d.grace_budget_seconds, d.shrinking_timer, d.round, d.style, d.version,
           case when d.cube is null
                then exists (select 1 from limited_ratings r
                              where r.set_code = d.set_code
                                and r.games_in_hand >= ${MIN_GAMES_IN_HAND})
                -- A cube's cards are rated from the set each was most played in.
                else exists (select 1 from limited_ratings r
                               join printings p on p.oracle_id = r.oracle_id
                              where p.id in (select jsonb_array_elements_text(d.cube->'printings'))
                                and r.games_in_hand >= ${MIN_GAMES_IN_HAND})
           end as rated
      from drafts d
      left join card_sets s on s.code = d.set_code
      join auth_users h on h.id = d.host_id
     where d.id = ${draftId}
  `);
  const draft = drafts.rows[0];
  if (draft === undefined) return null;

  const seats = await db.execute<{
    seat_number: number;
    bot_number: number;
    user_id: string;
    name: string;
    pack_source: string;
    deadline: Date | null;
    last_seen_at: Date | null;
    deck_id: number | null;
    waiting: number;
    picks: number;
  }>(sql`
    select x.seat_number, x.bot_number, x.user_id,
           case when x.bot_number = 0 then u.name else 'Bot ' || x.bot_number end as name,
           x.pack_source, x.deadline, x.last_seen_at, x.deck_id,
           (select count(*)::int
              from draft_packs p
             where p.draft_id = x.draft_id and p.round = ${draft.round}
               and p.holder_seat = x.seat_number
               and exists (select 1 from draft_cards c
                            where c.draft_id = p.draft_id and c.pack_number = p.pack_number
                              and c.picked_by_seat is null)) as waiting,
           (select count(*)::int from draft_cards c
             where c.draft_id = x.draft_id and c.picked_by_seat = x.seat_number) as picks
      from draft_seats x
      join auth_users u on u.id = x.user_id
     where x.draft_id = ${draftId}
     order by x.seat_number
  `);

  const awayBefore = now.getTime() - AWAY_AFTER_SECONDS * 1000;
  const mine = seats.rows.find((seat) => seat.user_id === userId && seat.bot_number === 0);
  const style = DRAFT_STYLES[DRAFT_STYLE_NAMES.find((name) => name === draft.style) ?? "booster"];
  return {
    id: Number(draft.id),
    setCode: draft.set_code,
    setName: draft.set_name,
    keyruneCode: draft.keyrune_code,
    boosterType: draft.booster_type,
    style: draft.style,
    status: draft.status,
    isHost: draft.host_id === userId,
    hostName: draft.host_name,
    maxSeats: draft.max_seats,
    entryFee: Cents.of(Number(draft.entry_fee_cents)),
    secondsPerPick: draft.seconds_per_pick,
    graceBudgetSeconds: draft.grace_budget_seconds,
    shrinkingTimer: draft.shrinking_timer,
    round: draft.round,
    packsPerPlayer: style.packsPerPlayer,
    passDirection: style.passDirection(Math.max(1, draft.round)),
    ratedBy17Lands: draft.rated,
    version: Number(draft.version),
    seats: seats.rows.map((seat) => ({
      seatNumber: seat.seat_number,
      name: seat.name,
      botNumber: seat.bot_number === 0 ? null : seat.bot_number,
      isHost: seat.user_id === draft.host_id && seat.bot_number === 0,
      isYou: seat.user_id === userId && seat.bot_number === 0,
      packSource: seat.pack_source === "ownPacks" ? "ownPacks" : "entryFee",
      waiting: draft.status === "drafting" ? seat.waiting : 0,
      picks: seat.picks,
      deadline: seat.deadline === null ? null : new Date(seat.deadline).toISOString(),
      away:
        seat.bot_number === 0 &&
        (seat.last_seen_at === null || new Date(seat.last_seen_at).getTime() < awayBefore),
    })),
    you:
      mine === undefined
        ? null
        : await yourSeat(db, draftId, userId, mine.seat_number, mine.deck_id),
  };
}

async function yourSeat(
  db: DbExecutor,
  draftId: number,
  userId: UserId,
  seatNumber: number,
  deckId: number | null,
): Promise<YourSeat> {
  const basics = await db.execute<{ printing_id: string; finish: string; quantity: number }>(sql`
    select printing_id, finish, count(*)::int as quantity
      from draft_basics
     where draft_id = ${draftId} and user_id = ${userId}
     group by printing_id, finish
     order by printing_id
  `);
  const botPicks = await db.execute<{ total: number }>(sql`
    select count(*)::int as total
      from draft_cards c
      join draft_seats x on x.draft_id = c.draft_id and x.seat_number = c.picked_by_seat
     where c.draft_id = ${draftId} and x.user_id = ${userId} and x.bot_number > 0
  `);
  return {
    seatNumber,
    basicsReceived: basics.rows.map((row) => ({
      printingId: row.printing_id,
      finish: row.finish,
      quantity: row.quantity,
    })),
    botPicks: botPicks.rows[0]?.total ?? 0,
    deckId: deckId === null ? null : Number(deckId),
  };
}

export type BoosterOption = Readonly<{
  setCode: string;
  setName: string;
  boosterType: string;
}>;

/** Every booster the app can open, newest set first: what a Lore Seeker may add (any set). */
export async function boosterOptions(db: DbExecutor): Promise<BoosterOption[]> {
  const rows = await db.execute<{ set_code: string; set_name: string; booster_type: string }>(sql`
    select b.set_code, s.name as set_name, b.booster_type
      from booster_configs b
      join card_sets s on s.code = b.set_code
     -- Only enabled sets have their cards in the catalog: a pack of anything else can't open.
     where s.is_enabled
     order by s.release_date desc, s.code, b.booster_type
  `);
  return rows.rows.map((row) => ({
    setCode: row.set_code,
    setName: row.set_name,
    boosterType: row.booster_type,
  }));
}

export type CubeChoice = Readonly<{ deckId: number; name: string; cards: number; seats: number }>;

/**
 * The actor's decks big enough to be a cube (design doc 77): 45 cards a player that aren't basic
 * lands, for two players at least. Biggest first.
 */
export async function cubeChoices(db: DbExecutor, actor: Actor): Promise<CubeChoice[]> {
  const rows = await db.execute<{ id: number; name: string; cards: number }>(sql`
    select d.id, d.name, sum(e.quantity)::int as cards
      from decks d
      join deck_entries e on e.deck_id = d.id and e.board in ('main', 'commander')
     where d.owner_id = ${actor.userId}
       and not exists (select 1 from printings p
                        where p.oracle_id = e.oracle_id
                          and p.type_line ~ '^Basic\\y.*\\yLand\\y')
     group by d.id, d.name
    having sum(e.quantity) >= ${CUBE_PACK_SIZE * DRAFT_STYLES.cube.packsPerPlayer * DRAFT_STYLES.cube.minSeats}
     order by cards desc, d.name
  `);
  return rows.rows.map((row) => ({
    deckId: Number(row.id),
    name: row.name,
    cards: row.cards,
    seats: cubeSeatsFor(row.cards),
  }));
}
