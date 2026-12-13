"use client";

import { useActionState } from "react";
import type { NotificationSettingsView } from "@/modules/notifications";
import { Card } from "@/ui/card";
import { Field, Input } from "@/ui/field";
import { Alert, SubmitButton } from "@/ui/form";
import {
  saveNotificationSettingsAction,
  sendTestNotificationAction,
  type SaveNotificationState,
  type TestNotificationState,
} from "./actions";

const INITIAL_SAVE_STATE: SaveNotificationState = { error: null, saved: false };
const INITIAL_TEST_STATE: TestNotificationState = { error: null, sent: false };

export function NotificationSettingsForm(props: { initial: NotificationSettingsView }) {
  const { initial } = props;
  const [saveState, saveAction] = useActionState(
    saveNotificationSettingsAction,
    INITIAL_SAVE_STATE,
  );
  const [testState, testAction] = useActionState(sendTestNotificationAction, INITIAL_TEST_STATE);

  return (
    <div className="flex flex-col gap-6">
      <Card padding="lg">
        <form action={saveAction} className="flex flex-col gap-5">
          {saveState.error !== null && <Alert tone="error">{saveState.error}</Alert>}
          {saveState.saved && <Alert tone="success">Notification settings saved.</Alert>}

          <Field
            label="Webhook or ntfy URL"
            hint="Works with ntfy topic URLs (e.g. https://ntfy.sh/your-topic), Discord webhooks, or Slack webhooks. Leave blank to disable."
          >
            <Input
              name="webhookUrl"
              type="url"
              defaultValue={initial.webhookUrl}
              placeholder="https://ntfy.sh/proxy-library-your-topic"
              controlSize="form"
            />
          </Field>

          <fieldset className="flex flex-col gap-3">
            <legend className="text-sm font-medium">Send notifications for</legend>
            <label className="flex items-start gap-2.5 text-sm">
              <input
                type="checkbox"
                name="notifyTrades"
                defaultChecked={initial.notifyTrades}
                className="mt-0.5"
              />
              <span>
                <strong>Trade activity</strong> — new offers, counter-offers, accepted and declined
                trades
              </span>
            </label>
            <label className="flex items-start gap-2.5 text-sm">
              <input
                type="checkbox"
                name="notifyWishlistAlerts"
                defaultChecked={initial.notifyWishlistAlerts}
                className="mt-0.5"
              />
              <span>
                <strong>Wishlist price alerts</strong> — when a wished card drops to or below your
                target price
              </span>
            </label>
          </fieldset>

          <div>
            <SubmitButton pendingText="Saving…">Save settings</SubmitButton>
          </div>
        </form>
      </Card>

      <Card padding="lg" className="flex flex-col gap-3">
        <h2 className="font-medium">Test delivery</h2>
        <p className="text-muted text-sm">
          Send a test ping to your saved webhook URL to verify it arrives.
        </p>
        {testState.error !== null && <Alert tone="error">{testState.error}</Alert>}
        {testState.sent && <Alert tone="success">Test notification sent.</Alert>}
        <form action={testAction}>
          <SubmitButton tone="secondary" pendingText="Sending…">
            Send test notification
          </SubmitButton>
        </form>
      </Card>
    </div>
  );
}
