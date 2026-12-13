import type { Fetch } from "@/shared/http";
import { err, ok, type Result } from "@/shared/kernel";
import type { Notifier } from "../application/ports";
import type { NotificationDeliveryFailed } from "../domain/errors";
import type { NotificationMessage } from "../domain/message";

// Outbound webhook / ntfy HTTP delivery adapter (zero external dependencies).

type WebhookKind = "discord" | "slack" | "ntfy";

function detectWebhookKind(webhookUrl: string): WebhookKind {
  try {
    const parsed = new URL(webhookUrl);
    const host = parsed.hostname.toLowerCase();
    if (
      (host === "discord.com" || host === "discordapp.com" || host.endsWith(".discord.com")) &&
      parsed.pathname.includes("/api/webhooks/")
    ) {
      return "discord";
    }
    if (host === "hooks.slack.com") {
      return "slack";
    }
  } catch {
    // Fall back to ntfy/plain-text format if URL parsing fails.
  }
  return "ntfy";
}

function buildRequestInit(webhookUrl: string, message: NotificationMessage): RequestInit {
  const webhookKind = detectWebhookKind(webhookUrl);
  if (webhookKind === "discord") {
    return {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: `**${message.title}**\n${message.body}\n${message.clickUrl}`,
      }),
    };
  }
  if (webhookKind === "slack") {
    return {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: `*${message.title}*\n${message.body}\n${message.clickUrl}`,
      }),
    };
  }
  // ntfy topic URLs (ntfy.sh or self-hosted) and generic plain-text webhooks.
  const headers: Record<string, string> = {
    "Content-Type": "text/plain; charset=utf-8",
    Title: message.title,
    Click: message.clickUrl,
  };
  if (message.tags !== undefined && message.tags.length > 0) {
    headers.Tags = message.tags.join(",");
  }
  return {
    method: "POST",
    headers,
    body: `${message.body}\n${message.clickUrl}`,
  };
}

/** Sends notifications via HTTP POST to ntfy, Discord, Slack, or generic webhook URLs. */
export function httpWebhookNotifier(fetchFn: Fetch): Notifier {
  async function send(
    webhookUrl: string,
    message: NotificationMessage,
  ): Promise<Result<void, NotificationDeliveryFailed>> {
    try {
      const response = await fetchFn(webhookUrl, buildRequestInit(webhookUrl, message));
      if (!response.ok) {
        return err({
          kind: "NotificationDeliveryFailed",
          reason: `webhook responded with HTTP ${response.status}`,
        });
      }
      return ok();
    } catch (error) {
      const reason = error instanceof Error ? error.message : "network request failed";
      return err({ kind: "NotificationDeliveryFailed", reason });
    }
  }

  return { send };
}
