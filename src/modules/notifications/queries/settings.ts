import { eq } from "drizzle-orm";
import type { Actor } from "@/modules/accounts";
import type { DbExecutor } from "@/shared/db";
import { notificationSettings } from "../infrastructure/schema";

export type NotificationSettingsView = Readonly<{
  webhookUrl: string;
  notifyTrades: boolean;
  notifyWishlistAlerts: boolean;
}>;

/** The signed-in player's outbound notification preferences (defaults when not configured). */
export async function settingsFor(db: DbExecutor, actor: Actor): Promise<NotificationSettingsView> {
  const [row] = await db
    .select()
    .from(notificationSettings)
    .where(eq(notificationSettings.userId, actor.userId));
  if (row === undefined) {
    return { webhookUrl: "", notifyTrades: false, notifyWishlistAlerts: false };
  }
  return {
    webhookUrl: row.webhookUrl ?? "",
    notifyTrades: row.notifyTrades,
    notifyWishlistAlerts: row.notifyWishlistAlerts,
  };
}
