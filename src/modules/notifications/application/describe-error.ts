import { assertNever } from "@/shared/kernel";
import type { SendTestNotificationError, UpdateNotificationSettingsError } from "../domain/errors";

// Plain sentences for every expected failure in the notifications module.

export function describeUpdateNotificationSettingsError(
  error: UpdateNotificationSettingsError,
): string {
  return `Webhook URL is not valid: ${error.reason}.`;
}

export function describeSendTestNotificationError(error: SendTestNotificationError): string {
  switch (error.kind) {
    case "WebhookNotConfigured":
      return "Save a webhook or ntfy URL before sending a test notification.";
    case "NotificationDeliveryFailed":
      return `Test notification failed: ${error.reason}.`;
    default:
      return assertNever(error);
  }
}
