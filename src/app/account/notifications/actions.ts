"use server";

import { z } from "zod";
import {
  describeSendTestNotificationError,
  describeUpdateNotificationSettingsError,
} from "@/modules/notifications";
import { parseForm } from "@/server/form-action";
import { readPage } from "@/server/page-instance";
import { revalidateNotifications } from "../paths";

export type SaveNotificationState = Readonly<{
  error: string | null;
  saved: boolean;
}>;

export type TestNotificationState = Readonly<{
  error: string | null;
  sent: boolean;
}>;

const NotificationSettingsFormSchema = z.object({
  webhookUrl: z.string().default(""),
  notifyTrades: z.string().optional(),
  notifyWishlistAlerts: z.string().optional(),
});

export async function saveNotificationSettingsAction(
  _previous: SaveNotificationState,
  formData: FormData,
): Promise<SaveNotificationState> {
  const { actor, capabilities } = await readPage();
  const parsed = parseForm(NotificationSettingsFormSchema, formData);
  if (!parsed.success) {
    return { error: "Please check the form and try again.", saved: false };
  }

  const result = await capabilities.notifications.updateSettings(actor, {
    webhookUrl: parsed.data.webhookUrl,
    notifyTrades: parsed.data.notifyTrades === "on",
    notifyWishlistAlerts: parsed.data.notifyWishlistAlerts === "on",
  });

  if (!result.ok) {
    return {
      error: describeUpdateNotificationSettingsError(result.error),
      saved: false,
    };
  }

  revalidateNotifications();
  return { error: null, saved: true };
}

export async function sendTestNotificationAction(): Promise<TestNotificationState> {
  const { actor, capabilities } = await readPage();
  const result = await capabilities.notifications.sendTestNotification(actor);
  if (!result.ok) {
    return {
      error: describeSendTestNotificationError(result.error),
      sent: false,
    };
  }
  return { error: null, sent: true };
}
