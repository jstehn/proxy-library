import { Cents } from "@/shared/kernel";

// Outbound notification message formatting (ntfy / Discord / Slack / generic webhook).

export type NotificationMessage = Readonly<{
  title: string;
  body: string;
  clickUrl: string;
  tags?: readonly string[];
}>;

export type TradeNotificationKind = "proposed" | "countered" | "accepted" | "declined";

function joinAppUrl(appUrl: string, path: string): string {
  const base = appUrl.endsWith("/") ? appUrl.slice(0, -1) : appUrl;
  return `${base}${path}`;
}

/** Formats a trade event notification with a direct link to the trade page. */
export function formatTradeNotification(input: {
  kind: TradeNotificationKind;
  actorName: string;
  tradeId: number;
  appUrl: string;
}): NotificationMessage {
  const clickUrl = joinAppUrl(input.appUrl, `/trades/${input.tradeId}`);
  switch (input.kind) {
    case "proposed":
      return {
        title: `New trade offer from ${input.actorName}`,
        body: `${input.actorName} sent you a trade proposal.`,
        clickUrl,
        tags: ["handshake"],
      };
    case "countered":
      return {
        title: `Counter-offer from ${input.actorName}`,
        body: `${input.actorName} countered your trade with new terms.`,
        clickUrl,
        tags: ["repeat"],
      };
    case "accepted":
      return {
        title: `Trade accepted by ${input.actorName}`,
        body: `${input.actorName} accepted your trade proposal.`,
        clickUrl,
        tags: ["white_check_mark"],
      };
    case "declined":
      return {
        title: `Trade declined by ${input.actorName}`,
        body: `${input.actorName} declined your trade proposal.`,
        clickUrl,
        tags: ["x"],
      };
  }
}

/** Formats a wishlist price-drop notification with a link to the wishlist page. */
export function formatWishlistAlert(input: {
  cardName: string;
  priceCents: Cents;
  targetCents: Cents;
  appUrl: string;
}): NotificationMessage {
  const clickUrl = joinAppUrl(input.appUrl, "/wishlist");
  return {
    title: `Wishlist price alert: ${input.cardName}`,
    body: `${input.cardName} is now ${Cents.format(input.priceCents)} (target ${Cents.format(input.targetCents)}).`,
    clickUrl,
    tags: ["chart_with_downwards_trend"],
  };
}

/** Formats a test notification triggered from the account settings page. */
export function formatTestNotification(appUrl: string): NotificationMessage {
  return {
    title: "Proxy Library test notification",
    body: "Your webhook notifications are configured and working.",
    clickUrl: joinAppUrl(appUrl, "/account/notifications"),
    tags: ["bell"],
  };
}
