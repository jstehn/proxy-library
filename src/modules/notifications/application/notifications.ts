import type { Actor } from "@/modules/accounts";
import { err, ok, type Result, type UserId } from "@/shared/kernel";
import { planWishlistAlerts } from "../domain/alerts";
import type { SendTestNotificationError, UpdateNotificationSettingsError } from "../domain/errors";
import {
  formatTestNotification,
  formatTradeNotification,
  formatWishlistAlert,
  type TradeNotificationKind,
} from "../domain/message";
import { checkWebhookUrl, type NotificationSettings } from "../domain/settings";
import type { NotificationsDependencies } from "./ports";

export type UpdateNotificationSettingsInput = Readonly<{
  webhookUrl: string;
  notifyTrades: boolean;
  notifyWishlistAlerts: boolean;
}>;

export type TradeAlertInput = Readonly<{
  tradeId: number;
  recipientUserId: UserId;
  kind: TradeNotificationKind;
  actorName: string;
}>;

export type WishlistAlertsReport = Readonly<{
  alerted: number;
  cleared: number;
  failed: number;
}>;

/** Notification settings, trade alerts, test pings, and wishlist price-drop alerts. */
export function makeNotifications(dependencies: NotificationsDependencies) {
  const { unitOfWork, notifier, clock, appUrl, logger } = dependencies;

  async function updateSettings(
    actor: Actor,
    input: UpdateNotificationSettingsInput,
  ): Promise<Result<NotificationSettings, UpdateNotificationSettingsError>> {
    const validatedUrl = checkWebhookUrl(input.webhookUrl);
    if (!validatedUrl.ok) return validatedUrl;

    const now = clock.now();
    const webhookUrl = validatedUrl.value;
    const settings: NotificationSettings = {
      userId: actor.userId,
      webhookUrl,
      // Clearing the webhook URL disables outbound toggles so the stored state stays honest.
      notifyTrades: webhookUrl !== null && input.notifyTrades,
      notifyWishlistAlerts: webhookUrl !== null && input.notifyWishlistAlerts,
      updatedAt: now,
    };

    return unitOfWork.run<NotificationSettings, UpdateNotificationSettingsError>(
      async ({ notificationSettings }) => {
        await notificationSettings.upsert(settings);
        return ok(settings);
      },
    );
  }

  async function sendTestNotification(
    actor: Actor,
  ): Promise<Result<void, SendTestNotificationError>> {
    const loaded = await unitOfWork.run<NotificationSettings | null, never>(
      async ({ notificationSettings }) => ok(await notificationSettings.get(actor.userId)),
    );
    const settings = loaded.ok ? loaded.value : null;
    if (settings === null || settings.webhookUrl === null) {
      return err({ kind: "WebhookNotConfigured" });
    }
    return notifier.send(settings.webhookUrl, formatTestNotification(appUrl));
  }

  /** Best-effort delivery of a trade notification to the recipient if they opted in. */
  async function notifyTrade(input: TradeAlertInput): Promise<void> {
    const loaded = await unitOfWork.run<NotificationSettings | null, never>(
      async ({ notificationSettings }) => ok(await notificationSettings.get(input.recipientUserId)),
    );
    const settings = loaded.ok ? loaded.value : null;
    if (settings === null || !settings.notifyTrades || settings.webhookUrl === null) return;

    const message = formatTradeNotification({
      kind: input.kind,
      actorName: input.actorName,
      tradeId: input.tradeId,
      appUrl,
    });
    const delivered = await notifier.send(settings.webhookUrl, message);
    if (!delivered.ok) {
      logger.warn("trade notification delivery failed", {
        tradeId: input.tradeId,
        recipientUserId: input.recipientUserId,
        kind: input.kind,
        reason: delivered.error.reason,
      });
    }
  }

  /**
   * Scans targeted wishes for players with wishlist alerts enabled, clears stale alert log rows,
   * and sends deduplicated price-drop notifications.
   */
  async function sendWishlistPriceAlerts(): Promise<WishlistAlertsReport> {
    const candidatesResult = await unitOfWork.run(async ({ wishlistAlerts }) =>
      ok(await wishlistAlerts.findCandidates()),
    );
    const candidates = candidatesResult.ok ? candidatesResult.value : [];
    const plan = planWishlistAlerts(candidates);

    if (plan.toClear.length > 0) {
      await unitOfWork.run(async ({ wishlistAlerts }) => {
        await wishlistAlerts.clearAlerts(plan.toClear);
        return ok();
      });
    }

    let alerted = 0;
    let failed = 0;
    for (const alert of plan.toAlert) {
      const message = formatWishlistAlert({
        cardName: alert.cardName,
        priceCents: alert.priceCents,
        targetCents: alert.targetCents,
        appUrl,
      });
      const delivered = await notifier.send(alert.webhookUrl, message);
      if (delivered.ok) {
        const now = clock.now();
        await unitOfWork.run(async ({ wishlistAlerts }) => {
          await wishlistAlerts.recordAlert(alert.wishId, alert.priceCents, now);
          return ok();
        });
        alerted += 1;
      } else {
        failed += 1;
        logger.warn("wishlist alert delivery failed", {
          wishId: alert.wishId,
          userId: alert.userId,
          reason: delivered.error.reason,
        });
      }
    }

    return { alerted, cleared: plan.toClear.length, failed };
  }

  return {
    updateSettings,
    sendTestNotification,
    notifyTrade,
    sendWishlistPriceAlerts,
  };
}

export type Notifications = ReturnType<typeof makeNotifications>;
