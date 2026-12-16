# Notifications

Messages sent outside the app, to a webhook each player sets for themselves: trade news and wishlist
price alerts. Code: `src/modules/notifications/`; the settings page is `/account/notifications`. Built
2026-12-13 (Project #44) without a design doc, so this page is its reference. Checked against `main`
(2026-12-15) by the tests named in brackets. The admin's own alerts about errors are separate
(`diagnostics.md`).

## Settings

1. **Everything is off until the player turns it on.** A player sets one webhook URL and chooses trade
   news, wishlist alerts, or both; clearing the URL turns both off. They can send themselves a test
   message. (`notifications.test.ts`)
2. **The URL is `http` or `https`, at most 500 characters.** Plain `http` and home-network addresses are
   allowed on purpose, for a self-hosted ntfy server. `localhost`, loopback (`127.*`, `::1`) and
   link-local (`169.254.*`) addresses are refused. The check reads the host as written and does not look
   up where a name points. (`checkWebhookUrl`, `domain/notifications.test.ts`)
3. **The message fits the service:** Discord and Slack webhooks are recognised by their address and get
   their own JSON; any other URL gets plain text with ntfy's `Title`, `Click` and `Tags` headers. Every
   message links back to the app (`APP_URL`). (`http-notifier.test.ts`)

## What is sent

4. **Trades:** the recipient hears about a new proposal; the proposer hears when it is accepted, declined
   or countered. A cancelled or expired trade sends nothing. The message names the other player, never
   the cards or the money. (`formatTradeNotification`, `trades.test.ts`)
5. **A trade never depends on its message.** It is sent after the trade is saved; a failed delivery is
   logged and not tried again. (`notifyBestEffort`, `notifications.test.ts`)
6. **Wishlist alerts** are for wishes with a target price and copies still missing, when the store's
   cheapest matching offer is at or below the target. Each wish alerts once, and again only if the price
   falls further, or goes back above the target and then returns (being filled or out of stock also
   resets it). (`planWishlistAlerts`, `domain/notifications.test.ts`)
7. **The worker sends wishlist alerts** in its regular loop, the `wishlist-alerts` job. Only a delivered
   alert is recorded, so a failed one is tried again on the next pass. (`worker/commands/schedule.ts`,
   `schedule.test.ts`)
