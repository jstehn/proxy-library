// Tables owned by the notifications module: outbound webhook settings and alert deduplication.
import { bigint, boolean, integer, pgTable, text } from "drizzle-orm/pg-core";
// Relative imports (not "@/…") because drizzle-kit loads this file outside the app.
import { players } from "../../accounts/infrastructure/schema";
import { wishes } from "../../wishlist/infrastructure/schema";
import { timestamptz } from "@/shared/db";

/** A player's outbound webhook / ntfy notification preferences. */
export const notificationSettings = pgTable("notification_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => players.userId, { onDelete: "cascade" }),
  webhookUrl: text("webhook_url"),
  notifyTrades: boolean("notify_trades").notNull().default(false),
  notifyWishlistAlerts: boolean("notify_wishlist_alerts").notNull().default(false),
  updatedAt: timestamptz("updated_at").notNull(),
});

/** Deduplicates wishlist price drop alerts so each wish alerts once per price drop. */
export const wishlistAlertLog = pgTable("wishlist_alert_log", {
  wishId: bigint("wish_id", { mode: "number" })
    .primaryKey()
    .references(() => wishes.id, { onDelete: "cascade" }),
  alertedPriceCents: integer("alerted_price_cents").notNull(),
  alertedAt: timestamptz("alerted_at").notNull(),
});
