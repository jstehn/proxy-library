import type { Cents, Clock, Logger, Result, UnitOfWork, UserId } from "@/shared/kernel";
import type { WishlistAlertCandidate } from "../domain/alerts";
import type { NotificationDeliveryFailed } from "../domain/errors";
import type { NotificationMessage } from "../domain/message";
import type { NotificationSettings } from "../domain/settings";

// Ports for outbound notification settings, delivery, and wishlist alert tracking.

export interface NotificationSettingsRepository {
  get(userId: UserId): Promise<NotificationSettings | null>;
  upsert(settings: NotificationSettings): Promise<void>;
}

export interface WishlistAlertRepository {
  /** Targeted wishes for players with wishlist alerts enabled, with current prices & alert log. */
  findCandidates(): Promise<WishlistAlertCandidate[]>;
  /** Records that an alert was sent for this wish at this price. */
  recordAlert(wishId: number, alertedPriceCents: Cents, alertedAt: Date): Promise<void>;
  /** Removes alert log entries for wishes no longer at target so future drops alert again. */
  clearAlerts(wishIds: readonly number[]): Promise<void>;
}

export interface Notifier {
  /** Sends a notification to the given webhook or ntfy URL. */
  send(
    webhookUrl: string,
    message: NotificationMessage,
  ): Promise<Result<void, NotificationDeliveryFailed>>;
}

export type NotificationsServices = {
  notificationSettings: NotificationSettingsRepository;
  wishlistAlerts: WishlistAlertRepository;
};

export type NotificationsDependencies = Readonly<{
  unitOfWork: UnitOfWork<NotificationsServices>;
  notifier: Notifier;
  clock: Clock;
  appUrl: string;
  logger: Logger;
}>;
