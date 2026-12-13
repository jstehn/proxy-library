// Every expected failure in the notifications module.

export type InvalidWebhookUrl = Readonly<{ kind: "InvalidWebhookUrl"; reason: string }>;
export type WebhookNotConfigured = Readonly<{ kind: "WebhookNotConfigured" }>;
export type NotificationDeliveryFailed = Readonly<{
  kind: "NotificationDeliveryFailed";
  reason: string;
}>;

export type UpdateNotificationSettingsError = InvalidWebhookUrl;
export type SendTestNotificationError = WebhookNotConfigured | NotificationDeliveryFailed;
