import { err, ok, type Result, type UserId } from "@/shared/kernel";
import type { InvalidWebhookUrl } from "./errors";

// Outbound notification preferences and webhook URL validation.

export const MAX_WEBHOOK_URL_LENGTH = 500;

export type NotificationSettings = Readonly<{
  userId: UserId;
  webhookUrl: string | null;
  notifyTrades: boolean;
  notifyWishlistAlerts: boolean;
  updatedAt: Date;
}>;

const BLOCKED_HOSTS = new Set(["localhost", "0.0.0.0", "[::1]", "::1"]);

function isBlockedHost(hostname: string): boolean {
  const lowered = hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(lowered)) return true;
  if (lowered.endsWith(".localhost")) return true;
  // Loopback IPv4 (127.0.0.0/8) and cloud metadata / link-local (169.254.0.0/16).
  if (lowered.startsWith("127.") || lowered.startsWith("169.254.")) return true;
  return false;
}

/**
 * Validates an outbound webhook or ntfy topic URL. An empty string clears the webhook.
 * Allows https:// and http:// (for homelab/LAN ntfy servers) while rejecting non-HTTP schemes,
 * loopback addresses, and cloud metadata hosts.
 */
export function checkWebhookUrl(raw: string): Result<string | null, InvalidWebhookUrl> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return ok(null);
  if (trimmed.length > MAX_WEBHOOK_URL_LENGTH) {
    return err({
      kind: "InvalidWebhookUrl",
      reason: `URL must be ${MAX_WEBHOOK_URL_LENGTH} characters or fewer`,
    });
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return err({ kind: "InvalidWebhookUrl", reason: "must be a valid http or https URL" });
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return err({ kind: "InvalidWebhookUrl", reason: "must start with https:// or http://" });
  }
  if (parsed.hostname.length === 0 || isBlockedHost(parsed.hostname)) {
    return err({
      kind: "InvalidWebhookUrl",
      reason: "loopback and link-local addresses are not allowed",
    });
  }
  return ok(trimmed);
}
