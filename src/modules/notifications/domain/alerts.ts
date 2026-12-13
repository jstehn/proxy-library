import type { Cents, UserId } from "@/shared/kernel";

// Pure deduplication logic for wishlist price-drop alerts.

export type WishlistAlertCandidate = Readonly<{
  wishId: number;
  userId: UserId;
  webhookUrl: string;
  cardName: string;
  targetCents: Cents;
  /** Cheapest currently available store offer for this wish, or null if not for sale. */
  currentPriceCents: Cents | null;
  /** Copies still wanted (quantity minus owned). */
  missing: number;
  /** Last alerted price from wishlist_alert_log, or null if never alerted. */
  lastAlertedPriceCents: Cents | null;
}>;

export type WishlistAlertToSend = Readonly<{
  wishId: number;
  userId: UserId;
  webhookUrl: string;
  cardName: string;
  priceCents: Cents;
  targetCents: Cents;
}>;

export type WishlistAlertPlan = Readonly<{
  /** Wishes that should send a notification now (at or below target, and lower than last alert). */
  toAlert: readonly WishlistAlertToSend[];
  /** Wish IDs whose previous alert log should be cleared because the wish is no longer at target. */
  toClear: readonly number[];
}>;

/**
 * Decides which wishes should trigger a price alert and which alert log entries should reset.
 * Each price drop alerts at most once per wish until the price drops further or rises back above
 * the target (or the wish is fulfilled / goes out of stock).
 */
export function planWishlistAlerts(
  candidates: readonly WishlistAlertCandidate[],
): WishlistAlertPlan {
  const toAlert: WishlistAlertToSend[] = [];
  const toClear: number[] = [];

  for (const candidate of candidates) {
    const isAtTarget =
      candidate.missing > 0 &&
      candidate.currentPriceCents !== null &&
      candidate.currentPriceCents <= candidate.targetCents;

    if (!isAtTarget) {
      if (candidate.lastAlertedPriceCents !== null) {
        toClear.push(candidate.wishId);
      }
      continue;
    }

    const currentPrice = candidate.currentPriceCents;
    if (
      candidate.lastAlertedPriceCents === null ||
      currentPrice < candidate.lastAlertedPriceCents
    ) {
      toAlert.push({
        wishId: candidate.wishId,
        userId: candidate.userId,
        webhookUrl: candidate.webhookUrl,
        cardName: candidate.cardName,
        priceCents: currentPrice,
        targetCents: candidate.targetCents,
      });
    }
  }

  return { toAlert, toClear };
}
