// Helpers every page and server action uses to find out who is signed in.
import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { Actor, AdminActor } from "@/modules/accounts";
import { getContainer } from "./composition/container";
import { setMetricUser } from "./observability";

/** What the sign-in button calls the outside provider (Authentik), or null when none is set up. */
export function externalSignInName(): string | null {
  return getContainer().config.oidc?.providerName ?? null;
}

/** The signed-in player, or null. Memoized per request so layout and page share one lookup. */
export const getCurrentActor = cache(async function getCurrentActor(): Promise<Actor | null> {
  const actor = await getContainer().accounts.getActor(await headers());
  if (actor !== null) setMetricUser(actor.userId);
  return actor;
});

/**
 * The signed-in player. Signed-out visitors are sent to /sign-in, and players who must
 * change their password (after an admin reset) are sent to do that first.
 */
export async function requireActor(options: { allowPasswordChangePending?: boolean } = {}) {
  const actor = await getCurrentActor();
  if (actor === null) redirect("/sign-in");
  if (actor.mustChangePassword && !options.allowPasswordChangePending) {
    redirect("/account/password");
  }
  return actor;
}

/** The signed-in admin. Anyone else sees "not found", which also hides that the page exists. */
export async function requireAdminActor(): Promise<AdminActor> {
  const admin = getContainer().accounts.asAdmin(await requireActor());
  if (admin === null) notFound();
  return admin;
}
