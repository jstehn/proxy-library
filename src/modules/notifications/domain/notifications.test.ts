import { describe, expect, it } from "vitest";
import { Cents, UserId, ok } from "@/shared/kernel";
import { planWishlistAlerts, type WishlistAlertCandidate } from "./alerts";
import { formatTestNotification, formatTradeNotification, formatWishlistAlert } from "./message";
import { checkWebhookUrl, MAX_WEBHOOK_URL_LENGTH } from "./settings";

const alice = UserId.of("alice");

describe("checkWebhookUrl", () => {
  it("accepts https and homelab http URLs, and treats blank as null", () => {
    expect(checkWebhookUrl("")).toEqual(ok(null));
    expect(checkWebhookUrl("   ")).toEqual(ok(null));
    expect(checkWebhookUrl("https://ntfy.sh/my-topic")).toEqual(ok("https://ntfy.sh/my-topic"));
    expect(checkWebhookUrl("http://192.168.1.50:8080/proxy-library")).toEqual(
      ok("http://192.168.1.50:8080/proxy-library"),
    );
    expect(checkWebhookUrl("https://discord.com/api/webhooks/123/abc")).toEqual(
      ok("https://discord.com/api/webhooks/123/abc"),
    );
  });

  it("rejects non-HTTP schemes, malformed URLs, loopback, metadata hosts, and overly long URLs", () => {
    expect(checkWebhookUrl("javascript:alert(1)").ok).toBe(false);
    expect(checkWebhookUrl("file:///etc/passwd").ok).toBe(false);
    expect(checkWebhookUrl("not-a-url").ok).toBe(false);
    expect(checkWebhookUrl("http://localhost:8080/topic").ok).toBe(false);
    expect(checkWebhookUrl("http://127.0.0.1:8080/topic").ok).toBe(false);
    expect(checkWebhookUrl("http://169.254.169.254/latest/meta-data/").ok).toBe(false);
    expect(checkWebhookUrl(`https://ntfy.sh/${"a".repeat(MAX_WEBHOOK_URL_LENGTH)}`).ok).toBe(false);
  });
});

describe("notification message formatting", () => {
  it("formats trade notifications with direct trade links", () => {
    const proposed = formatTradeNotification({
      kind: "proposed",
      actorName: "Alice",
      tradeId: 42,
      appUrl: "https://cards.example.com/",
    });
    expect(proposed.title).toContain("Alice");
    expect(proposed.clickUrl).toBe("https://cards.example.com/trades/42");

    const accepted = formatTradeNotification({
      kind: "accepted",
      actorName: "Bob",
      tradeId: 42,
      appUrl: "https://cards.example.com",
    });
    expect(accepted.title).toContain("accepted");
    expect(accepted.clickUrl).toBe("https://cards.example.com/trades/42");
  });

  it("formats wishlist alerts and test notifications", () => {
    const alert = formatWishlistAlert({
      cardName: "Sol Ring",
      priceCents: Cents.of(125),
      targetCents: Cents.of(150),
      appUrl: "https://cards.example.com",
    });
    expect(alert.title).toContain("Sol Ring");
    expect(alert.body).toContain("$1.25");
    expect(alert.body).toContain("$1.50");
    expect(alert.clickUrl).toBe("https://cards.example.com/wishlist");

    const test = formatTestNotification("https://cards.example.com");
    expect(test.clickUrl).toBe("https://cards.example.com/account/notifications");
  });
});

describe("planWishlistAlerts (deduplication and reset)", () => {
  function candidate(overrides: Partial<WishlistAlertCandidate>): WishlistAlertCandidate {
    return {
      wishId: 1,
      userId: alice,
      webhookUrl: "https://ntfy.sh/alice",
      cardName: "Sol Ring",
      targetCents: Cents.of(200),
      currentPriceCents: Cents.of(150),
      missing: 1,
      lastAlertedPriceCents: null,
      ...overrides,
    };
  }

  it("alerts once when at or below target, skips when already alerted at same or lower price", () => {
    const first = planWishlistAlerts([candidate({ wishId: 1, lastAlertedPriceCents: null })]);
    expect(first.toAlert).toHaveLength(1);
    expect(first.toClear).toEqual([]);

    const duplicate = planWishlistAlerts([
      candidate({
        wishId: 1,
        currentPriceCents: Cents.of(150),
        lastAlertedPriceCents: Cents.of(150),
      }),
    ]);
    expect(duplicate.toAlert).toEqual([]);
    expect(duplicate.toClear).toEqual([]);

    const higherStillUnderTarget = planWishlistAlerts([
      candidate({
        wishId: 1,
        currentPriceCents: Cents.of(180),
        lastAlertedPriceCents: Cents.of(150),
      }),
    ]);
    expect(higherStillUnderTarget.toAlert).toEqual([]);
  });

  it("alerts again when the price drops further below the previously alerted price", () => {
    const dropped = planWishlistAlerts([
      candidate({
        wishId: 1,
        currentPriceCents: Cents.of(120),
        lastAlertedPriceCents: Cents.of(150),
      }),
    ]);
    expect(dropped.toAlert).toHaveLength(1);
    expect(dropped.toAlert[0]?.priceCents).toBe(120);
  });

  it("clears the alert log when price rises above target, goes out of stock, or wish is fulfilled", () => {
    const plan = planWishlistAlerts([
      candidate({
        wishId: 1,
        currentPriceCents: Cents.of(250),
        lastAlertedPriceCents: Cents.of(150),
      }),
      candidate({ wishId: 2, currentPriceCents: null, lastAlertedPriceCents: Cents.of(150) }),
      candidate({ wishId: 3, missing: 0, lastAlertedPriceCents: Cents.of(150) }),
      candidate({ wishId: 4, currentPriceCents: Cents.of(250), lastAlertedPriceCents: null }),
    ]);
    expect(plan.toAlert).toEqual([]);
    expect(plan.toClear).toEqual([1, 2, 3]);
  });
});
