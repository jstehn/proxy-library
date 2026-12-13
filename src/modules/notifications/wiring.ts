import { pick } from "@/shared/kernel";
import type { Notifications } from "./application/notifications";

// The notifications module's capabilities (ADR 0026): only what callers use.

export function wireNotificationCapabilities({
  notifications,
}: Readonly<{ notifications: Notifications }>) {
  return {
    notifications: pick(notifications, "updateSettings", "sendTestNotification"),
  };
}
