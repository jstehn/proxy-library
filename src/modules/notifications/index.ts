// The notifications module's public API: the only file other modules and the app may import.
export {
  describeSendTestNotificationError,
  describeUpdateNotificationSettingsError,
} from "./application/describe-error";
export { makeNotifications, type Notifications } from "./application/notifications";
export type { NotificationSettingsView } from "./queries/settings";
export * as notificationQueries from "./queries";
