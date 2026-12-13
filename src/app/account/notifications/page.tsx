import Link from "next/link";
import { readPage } from "@/server/page-instance";
import { NotificationSettingsForm } from "./notifications-form";

export default async function NotificationsPage() {
  const { actor, reads } = await readPage();
  const initial = await reads.notifications.settingsFor(actor);

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-12">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Notifications</h1>
          <p className="text-muted text-sm">
            Get trade updates and wishlist price alerts outside the app.
          </p>
        </div>
        <Link href="/account" className="text-sm underline">
          Account
        </Link>
      </header>
      <NotificationSettingsForm initial={initial} />
    </main>
  );
}
