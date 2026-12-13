import { and, eq, isNotNull, sql } from "drizzle-orm";
import {
  offersFor,
  offersOf,
  ownedToward,
  wishFromStored,
  type OwnedStack,
} from "@/modules/wishlist";
import { wishes } from "@/modules/wishlist/infrastructure/schema";
import { textArray, type DbExecutor } from "@/shared/db";
import { Cents, UserId } from "@/shared/kernel";
import { FinishSchema } from "@/shared/mtg";
import type { NotificationSettingsRepository, WishlistAlertRepository } from "../application/ports";
import type { WishlistAlertCandidate } from "../domain/alerts";
import type { NotificationSettings } from "../domain/settings";
import { notificationSettings, wishlistAlertLog } from "./schema";

export function drizzleNotificationSettingsRepository(
  db: DbExecutor,
): NotificationSettingsRepository {
  async function get(userId: UserId): Promise<NotificationSettings | null> {
    const [row] = await db
      .select()
      .from(notificationSettings)
      .where(eq(notificationSettings.userId, userId));
    if (row === undefined) return null;
    return {
      userId: UserId.of(row.userId),
      webhookUrl: row.webhookUrl,
      notifyTrades: row.notifyTrades,
      notifyWishlistAlerts: row.notifyWishlistAlerts,
      updatedAt: row.updatedAt,
    };
  }

  async function upsert(settings: NotificationSettings): Promise<void> {
    const fields = {
      webhookUrl: settings.webhookUrl,
      notifyTrades: settings.notifyTrades,
      notifyWishlistAlerts: settings.notifyWishlistAlerts,
      updatedAt: settings.updatedAt,
    };
    await db
      .insert(notificationSettings)
      .values({ userId: settings.userId, ...fields })
      .onConflictDoUpdate({ target: notificationSettings.userId, set: fields });
  }

  return { get, upsert };
}

export function drizzleWishlistAlertRepository(db: DbExecutor): WishlistAlertRepository {
  async function findCandidates(): Promise<WishlistAlertCandidate[]> {
    const rows = await db
      .select({
        wish: wishes,
        webhookUrl: notificationSettings.webhookUrl,
        alertedPriceCents: wishlistAlertLog.alertedPriceCents,
      })
      .from(wishes)
      .innerJoin(notificationSettings, eq(notificationSettings.userId, wishes.userId))
      .leftJoin(wishlistAlertLog, eq(wishlistAlertLog.wishId, wishes.id))
      .where(
        and(
          eq(notificationSettings.notifyWishlistAlerts, true),
          isNotNull(notificationSettings.webhookUrl),
          isNotNull(wishes.targetCents),
        ),
      );

    if (rows.length === 0) return [];

    const oracleIds = [...new Set(rows.map((row) => row.wish.oracleId))];
    const userIds = [...new Set(rows.map((row) => row.wish.userId))];

    const [offers, ownedResult, nameResult] = await Promise.all([
      offersOf(db, oracleIds),
      db.execute<{
        user_id: string;
        oracle_id: string;
        printing_id: string;
        finish: string;
        quantity: number;
      }>(sql`
        select c.user_id, p.oracle_id, c.printing_id, c.finish, c.quantity
          from collection_cards c join printings p on p.id = c.printing_id
         where c.user_id = any(${textArray(userIds)})
           and p.oracle_id = any(${textArray(oracleIds)})
      `),
      db.execute<{ oracle_id: string; name: string }>(sql`
        select distinct on (oracle_id) oracle_id, name from printings
         where oracle_id = any(${textArray(oracleIds)})
      `),
    ]);

    const ownedByUser = new Map<string, OwnedStack[]>();
    for (const row of ownedResult.rows) {
      const stacks = ownedByUser.get(row.user_id) ?? [];
      stacks.push({
        oracleId: row.oracle_id,
        printingId: row.printing_id,
        finish: FinishSchema.parse(row.finish),
        quantity: row.quantity,
      });
      ownedByUser.set(row.user_id, stacks);
    }

    const nameByOracle = new Map(nameResult.rows.map((row) => [row.oracle_id, row.name]));

    const candidates: WishlistAlertCandidate[] = [];
    for (const row of rows) {
      if (row.webhookUrl === null || row.wish.targetCents === null) continue;
      const wish = wishFromStored(row.wish);
      const bestOffer = offersFor(wish, offers)[0] ?? null;
      const owned = ownedToward(wish.target, ownedByUser.get(row.wish.userId) ?? []);
      const missing = Math.max(0, wish.quantity - owned);
      candidates.push({
        wishId: row.wish.id,
        userId: UserId.of(row.wish.userId),
        webhookUrl: row.webhookUrl,
        cardName: bestOffer?.name ?? nameByOracle.get(row.wish.oracleId) ?? "Unknown card",
        targetCents: Cents.of(row.wish.targetCents),
        currentPriceCents: bestOffer === null ? null : bestOffer.price,
        missing,
        lastAlertedPriceCents:
          row.alertedPriceCents === null ? null : Cents.of(row.alertedPriceCents),
      });
    }

    return candidates;
  }

  async function recordAlert(
    wishId: number,
    alertedPriceCents: Cents,
    alertedAt: Date,
  ): Promise<void> {
    await db
      .insert(wishlistAlertLog)
      .values({ wishId, alertedPriceCents, alertedAt })
      .onConflictDoUpdate({
        target: wishlistAlertLog.wishId,
        set: { alertedPriceCents, alertedAt },
      });
  }

  async function clearAlerts(wishIds: readonly number[]): Promise<void> {
    if (wishIds.length === 0) return;
    await db.execute(
      sql`delete from wishlist_alert_log where wish_id = any(${sql.param([...wishIds])}::bigint[])`,
    );
  }

  return { findCandidates, recordAlert, clearAlerts };
}
