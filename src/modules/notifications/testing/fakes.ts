import { err, ok, type Cents, type Result, type UserId } from "@/shared/kernel";
import type {
  NotificationSettingsRepository,
  Notifier,
  WishlistAlertRepository,
} from "../application/ports";
import type { WishlistAlertCandidate } from "../domain/alerts";
import type { NotificationDeliveryFailed } from "../domain/errors";
import type { NotificationMessage } from "../domain/message";
import type { NotificationSettings } from "../domain/settings";

// In-memory stand-ins for the notifications ports.

export function inMemoryNotificationSettingsRepository() {
  const rows = new Map<UserId, NotificationSettings>();
  const repository: NotificationSettingsRepository = {
    async get(userId) {
      return rows.get(userId) ?? null;
    },
    async upsert(settings) {
      rows.set(settings.userId, settings);
    },
  };
  return { ...repository, rows };
}

export function inMemoryWishlistAlertRepository(initialCandidates: WishlistAlertCandidate[] = []) {
  const candidates = new Map<number, WishlistAlertCandidate>(
    initialCandidates.map((candidate) => [candidate.wishId, candidate]),
  );
  const alerted = new Map<number, { priceCents: Cents; alertedAt: Date }>();
  const clearedIds: number[] = [];

  const repository: WishlistAlertRepository = {
    async findCandidates() {
      return [...candidates.values()].map((candidate) => ({
        ...candidate,
        lastAlertedPriceCents:
          alerted.get(candidate.wishId)?.priceCents ?? candidate.lastAlertedPriceCents,
      }));
    },
    async recordAlert(wishId, alertedPriceCents, alertedAt) {
      alerted.set(wishId, { priceCents: alertedPriceCents, alertedAt });
      const existing = candidates.get(wishId);
      if (existing !== undefined) {
        candidates.set(wishId, { ...existing, lastAlertedPriceCents: alertedPriceCents });
      }
    },
    async clearAlerts(wishIds) {
      for (const wishId of wishIds) {
        clearedIds.push(wishId);
        alerted.delete(wishId);
        const existing = candidates.get(wishId);
        if (existing !== undefined) {
          candidates.set(wishId, { ...existing, lastAlertedPriceCents: null });
        }
      }
    },
  };

  return {
    ...repository,
    candidates,
    alerted,
    clearedIds,
    setCandidate(candidate: WishlistAlertCandidate) {
      candidates.set(candidate.wishId, candidate);
    },
  };
}

export type SentNotification = Readonly<{
  webhookUrl: string;
  message: NotificationMessage;
}>;

export function inMemoryNotifier(
  options: { failWith?: string } = {},
): Notifier & { sent: SentNotification[]; setFailure: (reason: string | null) => void } {
  const sent: SentNotification[] = [];
  let failWith: string | null = options.failWith ?? null;

  async function send(
    webhookUrl: string,
    message: NotificationMessage,
  ): Promise<Result<void, NotificationDeliveryFailed>> {
    if (failWith !== null) {
      return err({ kind: "NotificationDeliveryFailed", reason: failWith });
    }
    sent.push({ webhookUrl, message });
    return ok();
  }

  return {
    send,
    sent,
    setFailure(reason: string | null) {
      failWith = reason;
    },
  };
}
