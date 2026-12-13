import { sql } from "drizzle-orm";
import type { Actor } from "@/modules/accounts";
import type { DbExecutor } from "@/shared/db";
import { mapFeedRows, type FeedRow } from "./map-feed-row";

// The activity feed (design doc 11, section 2): newest first, with players' display names.

export type FeedItem =
  | Readonly<{
      id: number;
      kind: "pull";
      at: string;
      actor: string;
      actorUsername?: string;
      isOwn: boolean;
      itemId?: number;
      itemName: string;
      cards: FeedCard[];
    }>
  | Readonly<{
      id: number;
      kind: "purchase";
      at: string;
      actor: string;
      actorUsername?: string;
      productName: string;
      quantity: number;
    }>
  | Readonly<{
      id: number;
      kind: "trade";
      at: string;
      actor: string;
      actorUsername?: string;
      other: string;
      cardsMoved: number;
      moneyChanged: boolean;
    }>
  | Readonly<{
      id: number;
      kind: "draft";
      at: string;
      actor: string;
      actorUsername?: string;
      setName: string;
      players: number;
    }>
  | Readonly<{
      id: number;
      kind: "deckShared";
      at: string;
      actor: string;
      actorUsername?: string;
      deckId: number;
      deckName: string;
      format: string;
    }>
  | Readonly<{
      id: number;
      kind: "deckComment";
      at: string;
      actor: string;
      actorUsername?: string;
      /** The deck's owner. */
      other: string;
      deckId: number;
      deckName: string;
    }>;

export type FeedCard = Readonly<{
  printingId: string;
  name: string;
  finish: string;
  rarity: string;
  priceCents: number | null;
}>;

export type ActivityScope = "all" | "friends";

const SHARED_DECK_FILTER = sql`(e.kind not in ('deckShared', 'deckComment')
  or exists (select 1 from decks d
              where d.id = (e.payload->>'deckId')::bigint and d.visibility = 'shared'))`;

/**
 * The newest events, newest first. A deck's events ("shared a deck", "commented on") show only
 * while the deck exists and is shared: a deleted deck, a reset player's deck, or one made private
 * again drops out, so the feed never links to a deck you can't open or names a private one
 * (design doc 21, rule 9). Checked when reading, so the events themselves are never changed.
 * The "friends" scope is the viewer's friends and the viewer: the read takes the `Actor`, never an
 * id from the caller (design doc 67, kind S).
 */
export async function feed(
  db: DbExecutor,
  actor: Actor,
  options: Readonly<{ limit?: number; scope?: ActivityScope }> = {},
): Promise<FeedItem[]> {
  const { limit = 50, scope = "all" } = options;
  const viewerId = actor.userId;
  const scopeFilter =
    scope === "friends"
      ? sql`and (
          e.actor_id = ${viewerId}
          or exists (
            select 1 from friendships f
             where f.status = 'accepted'
               and ((f.requester_id = ${viewerId} and f.addressee_id = e.actor_id)
                 or (f.addressee_id = ${viewerId} and f.requester_id = e.actor_id))
          )
        )`
      : sql``;

  const rows = await db.execute<FeedRow>(sql`
    select e.id, e.kind, e.occurred_at, a.name as actor,
           coalesce(a.username, a.id) as actor_username,
           e.actor_id = ${viewerId} as is_own,
           o.name as other, e.payload
      from activity_events e
      join auth_users a on a.id = e.actor_id
      left join auth_users o on o.id = e.payload->>'otherId'
     where ${SHARED_DECK_FILTER}
       ${scopeFilter}
     order by e.occurred_at desc, e.id desc
     limit ${limit}
  `);
  return mapFeedRows(rows.rows);
}

/**
 * Recent activity for a specific player's profile: events acted by `targetUserId` plus completed
 * trades where they were the counterparty (`otherId`), respecting shared-deck visibility.
 */
export async function forPlayer(
  db: DbExecutor,
  actor: Actor,
  targetUserId: string,
  limit = 20,
): Promise<FeedItem[]> {
  const viewerId = actor.userId;
  const rows = await db.execute<FeedRow>(sql`
    select e.id, e.kind, e.occurred_at, a.name as actor,
           coalesce(a.username, a.id) as actor_username,
           e.actor_id = ${viewerId} as is_own,
           o.name as other, e.payload
      from activity_events e
      join auth_users a on a.id = e.actor_id
      left join auth_users o on o.id = e.payload->>'otherId'
     where ${SHARED_DECK_FILTER}
       and (
         e.actor_id = ${targetUserId}
         or (e.kind = 'trade' and e.payload->>'otherId' = ${targetUserId})
       )
     order by e.occurred_at desc, e.id desc
     limit ${limit}
  `);
  return mapFeedRows(rows.rows);
}
