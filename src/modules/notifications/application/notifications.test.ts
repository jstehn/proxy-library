import { beforeEach, describe, expect, it } from "vitest";
import { testActor } from "@/modules/accounts/testing/actors";
import { Cents, err } from "@/shared/kernel";
import { fixedClock, inMemoryUnitOfWork, recordingLogger } from "@/shared/kernel/testing";
import {
  inMemoryNotificationSettingsRepository,
  inMemoryNotifier,
  inMemoryWishlistAlertRepository,
} from "../testing/fakes";
import { makeNotifications } from "./notifications";

const alice = testActor({ name: "alice" });
const bob = testActor({ name: "bob" });
const now = new Date("2026-12-13T12:00:00Z");

let settingsRepo: ReturnType<typeof inMemoryNotificationSettingsRepository>;
let wishlistAlertsRepo: ReturnType<typeof inMemoryWishlistAlertRepository>;
let notifier: ReturnType<typeof inMemoryNotifier>;
let notifications: ReturnType<typeof makeNotifications>;

beforeEach(() => {
  settingsRepo = inMemoryNotificationSettingsRepository();
  wishlistAlertsRepo = inMemoryWishlistAlertRepository();
  notifier = inMemoryNotifier();
  notifications = makeNotifications({
    unitOfWork: inMemoryUnitOfWork({
      notificationSettings: settingsRepo,
      wishlistAlerts: wishlistAlertsRepo,
    }),
    notifier,
    clock: fixedClock(now),
    appUrl: "https://cards.example.com",
    logger: recordingLogger(),
  });
});

describe("updateSettings and sendTestNotification", () => {
  it("validates webhook URL, saves preferences, and sends a test notification", async () => {
    expect(await notifications.sendTestNotification(alice)).toEqual(
      err({ kind: "WebhookNotConfigured" }),
    );

    const bad = await notifications.updateSettings(alice, {
      webhookUrl: "javascript:alert(1)",
      notifyTrades: true,
      notifyWishlistAlerts: true,
    });
    expect(bad.ok).toBe(false);

    const saved = await notifications.updateSettings(alice, {
      webhookUrl: "https://ntfy.sh/alice-cards",
      notifyTrades: true,
      notifyWishlistAlerts: false,
    });
    expect(saved.ok).toBe(true);

    const sent = await notifications.sendTestNotification(alice);
    expect(sent.ok).toBe(true);
    expect(notifier.sent).toHaveLength(1);
    expect(notifier.sent[0]?.webhookUrl).toBe("https://ntfy.sh/alice-cards");
    expect(notifier.sent[0]?.message.clickUrl).toBe(
      "https://cards.example.com/account/notifications",
    );
  });

  it("clears toggles when webhook URL is cleared", async () => {
    const saved = await notifications.updateSettings(alice, {
      webhookUrl: "   ",
      notifyTrades: true,
      notifyWishlistAlerts: true,
    });
    expect(saved.ok && saved.value).toMatchObject({
      webhookUrl: null,
      notifyTrades: false,
      notifyWishlistAlerts: false,
    });
  });
});

describe("notifyTrade", () => {
  it("delivers only when recipient enabled trade notifications with a webhook URL", async () => {
    await notifications.notifyTrade({
      tradeId: 10,
      recipientUserId: bob.userId,
      kind: "proposed",
      actorName: alice.displayName,
    });
    expect(notifier.sent).toHaveLength(0);

    await notifications.updateSettings(bob, {
      webhookUrl: "https://ntfy.sh/bob-cards",
      notifyTrades: true,
      notifyWishlistAlerts: false,
    });
    await notifications.notifyTrade({
      tradeId: 10,
      recipientUserId: bob.userId,
      kind: "proposed",
      actorName: alice.displayName,
    });
    expect(notifier.sent).toHaveLength(1);
    expect(notifier.sent[0]?.message.clickUrl).toBe("https://cards.example.com/trades/10");
  });
});

describe("sendWishlistPriceAlerts", () => {
  it("deduplicates alerts, re-alerts on deeper drops, and resets when price rises above target", async () => {
    wishlistAlertsRepo.setCandidate({
      wishId: 101,
      userId: alice.userId,
      webhookUrl: "https://ntfy.sh/alice-cards",
      cardName: "Rhystic Study",
      targetCents: Cents.of(3000),
      currentPriceCents: Cents.of(2800),
      missing: 1,
      lastAlertedPriceCents: null,
    });

    // First run alerts once.
    expect(await notifications.sendWishlistPriceAlerts()).toEqual({
      alerted: 1,
      cleared: 0,
      failed: 0,
    });
    expect(notifier.sent).toHaveLength(1);

    // Second run at same price does not re-alert.
    expect(await notifications.sendWishlistPriceAlerts()).toEqual({
      alerted: 0,
      cleared: 0,
      failed: 0,
    });
    expect(notifier.sent).toHaveLength(1);

    // Price drops further: alerts again.
    wishlistAlertsRepo.setCandidate({
      wishId: 101,
      userId: alice.userId,
      webhookUrl: "https://ntfy.sh/alice-cards",
      cardName: "Rhystic Study",
      targetCents: Cents.of(3000),
      currentPriceCents: Cents.of(2500),
      missing: 1,
      lastAlertedPriceCents: Cents.of(2800),
    });
    expect(await notifications.sendWishlistPriceAlerts()).toEqual({
      alerted: 1,
      cleared: 0,
      failed: 0,
    });
    expect(notifier.sent).toHaveLength(2);

    // Price rises above target: clears alert log.
    wishlistAlertsRepo.setCandidate({
      wishId: 101,
      userId: alice.userId,
      webhookUrl: "https://ntfy.sh/alice-cards",
      cardName: "Rhystic Study",
      targetCents: Cents.of(3000),
      currentPriceCents: Cents.of(3500),
      missing: 1,
      lastAlertedPriceCents: Cents.of(2500),
    });
    expect(await notifications.sendWishlistPriceAlerts()).toEqual({
      alerted: 0,
      cleared: 1,
      failed: 0,
    });

    // Price drops back to target: alerts again because log was cleared!
    wishlistAlertsRepo.setCandidate({
      wishId: 101,
      userId: alice.userId,
      webhookUrl: "https://ntfy.sh/alice-cards",
      cardName: "Rhystic Study",
      targetCents: Cents.of(3000),
      currentPriceCents: Cents.of(2900),
      missing: 1,
      lastAlertedPriceCents: null,
    });
    expect(await notifications.sendWishlistPriceAlerts()).toEqual({
      alerted: 1,
      cleared: 0,
      failed: 0,
    });
    expect(notifier.sent).toHaveLength(3);
  });

  it("does not record an alert when delivery fails so the next tick retries", async () => {
    wishlistAlertsRepo.setCandidate({
      wishId: 202,
      userId: alice.userId,
      webhookUrl: "https://ntfy.sh/alice-cards",
      cardName: "Sol Ring",
      targetCents: Cents.of(200),
      currentPriceCents: Cents.of(150),
      missing: 1,
      lastAlertedPriceCents: null,
    });
    notifier.setFailure("HTTP 503");

    expect(await notifications.sendWishlistPriceAlerts()).toEqual({
      alerted: 0,
      cleared: 0,
      failed: 1,
    });
    expect(wishlistAlertsRepo.alerted.has(202)).toBe(false);
  });
});
