import { and, asc, eq, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { PrintingId } from "@/modules/catalog";
import { collectionCards } from "@/modules/collection/game/infrastructure/schema";
import { players } from "@/modules/accounts/infrastructure/schema";
import type { DbExecutor } from "@/shared/db";
import { Cents, UserId, assertNever } from "@/shared/kernel";
import { type Finish, FinishSchema } from "@/shared/mtg";
import type { Holdings, NewTrade, TradePlayers, TradeRepository } from "../application/ports";
import { TradeId, type Trade, type TradeItem } from "../domain/trade";
import { tradeItems, trades } from "./schema";

const StatusSchema = z.enum([
  "proposed",
  "accepted",
  "declined",
  "cancelled",
  "countered",
  "expired",
]);
const SideSchema = z.enum(["proposer", "recipient"]);

function itemColumns(item: TradeItem) {
  switch (item.kind) {
    case "card":
      return {
        kind: "card",
        printingId: item.printingId,
        finish: item.finish,
        quantity: item.quantity,
      };
    case "money":
      return { kind: "money", amountCents: item.amount };
    default:
      return assertNever(item);
  }
}

type ItemRow = typeof tradeItems.$inferSelect;

function toItem(row: ItemRow): TradeItem {
  const from = SideSchema.parse(row.fromSide);
  if (row.kind === "money" && row.amountCents !== null)
    return { kind: "money", from, amount: Cents.of(row.amountCents) };
  if (
    row.kind === "card" &&
    row.printingId !== null &&
    row.finish !== null &&
    row.quantity !== null
  ) {
    return {
      kind: "card",
      from,
      printingId: PrintingId.of(row.printingId),
      finish: FinishSchema.parse(row.finish),
      quantity: row.quantity,
    };
  }
  throw new Error(`trade item ${row.tradeId}/${row.position} has an impossible shape`);
}

export function drizzleTradeRepository(db: DbExecutor): TradeRepository {
  async function create(trade: NewTrade): Promise<TradeId> {
    const [row] = await db
      .insert(trades)
      .values({
        proposerId: trade.proposerId,
        recipientId: trade.recipientId,
        status: "proposed",
        message: trade.message,
        replacesId: trade.replacesId,
        createdAt: trade.createdAt,
        expiresAt: trade.expiresAt,
      })
      .returning({ id: trades.id });
    await db.insert(tradeItems).values(
      trade.items.map((item, position) => ({
        tradeId: row.id,
        position,
        fromSide: item.from,
        ...itemColumns(item),
      })),
    );
    return TradeId.of(row.id);
  }

  async function lock(tradeId: TradeId): Promise<Trade | null> {
    const [row] = await db.select().from(trades).where(eq(trades.id, tradeId)).for("update");
    if (row === undefined) return null;
    const items = await db
      .select()
      .from(tradeItems)
      .where(eq(tradeItems.tradeId, tradeId))
      .orderBy(asc(tradeItems.position));
    return {
      id: TradeId.of(row.id),
      proposerId: UserId.of(row.proposerId),
      recipientId: UserId.of(row.recipientId),
      status: StatusSchema.parse(row.status),
      items: items.map(toItem),
      message: row.message,
      replacesId: row.replacesId === null ? null : TradeId.of(row.replacesId),
      createdAt: row.createdAt,
      decidedAt: row.decidedAt,
      expiresAt: row.expiresAt,
    };
  }

  async function decide(trade: Trade): Promise<void> {
    await db
      .update(trades)
      .set({ status: trade.status, decidedAt: trade.decidedAt })
      .where(eq(trades.id, trade.id));
  }

  async function openInvolving(userId: UserId): Promise<TradeId[]> {
    const rows = await db
      .select({ id: trades.id })
      .from(trades)
      .where(
        and(
          eq(trades.status, "proposed"),
          or(eq(trades.proposerId, userId), eq(trades.recipientId, userId)),
        ),
      )
      .orderBy(asc(trades.id));
    return rows.map((row) => TradeId.of(row.id));
  }

  async function countOpenProposedBy(userId: UserId): Promise<number> {
    const [row] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(trades)
      .where(and(eq(trades.proposerId, userId), eq(trades.status, "proposed")));
    return row?.total ?? 0;
  }

  async function expireStale(now: Date): Promise<number> {
    const expired = await db
      .update(trades)
      .set({ status: "expired", decidedAt: now })
      .where(
        and(eq(trades.status, "proposed"), isNotNull(trades.expiresAt), lte(trades.expiresAt, now)),
      )
      .returning({ id: trades.id });
    return expired.length;
  }

  return { create, lock, decide, openInvolving, countOpenProposedBy, expireStale };
}

export function drizzleTradePlayers(db: DbExecutor): TradePlayers {
  return {
    async isActive(userId: UserId) {
      const [row] = await db
        .select({ userId: players.userId })
        .from(players)
        .where(and(eq(players.userId, userId), isNull(players.disabledAt)));
      return row !== undefined;
    },
  };
}

export function drizzleHoldings(db: DbExecutor): Holdings {
  return {
    async copies(userId: UserId, printingId: PrintingId, finish: Finish) {
      const [row] = await db
        .select({ quantity: sql<number>`${collectionCards.quantity}` })
        .from(collectionCards)
        .where(
          and(
            eq(collectionCards.userId, userId),
            eq(collectionCards.printingId, printingId),
            eq(collectionCards.finish, finish),
          ),
        );
      return row?.quantity ?? 0;
    },
  };
}
