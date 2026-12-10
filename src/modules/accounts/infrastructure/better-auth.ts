import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { genericOAuth, username } from "better-auth/plugins";
import type { Clock } from "@/shared/kernel";
import type { Database } from "@/shared/db";
import { createLogger } from "@/shared/logger";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from "../domain/credentials";
import { EXTERNAL_PROVIDER_ID } from "../domain/external-sign-in";
import { authAccounts, authSessions, authUsers, authVerifications } from "./schema";

const DAY_IN_SECONDS = 24 * 60 * 60;

const authLogger = createLogger("auth");

/**
 * Better Auth's own messages, through our logger (design doc 78), so they are JSON lines with a
 * level like everything else. "Provider skipped" (Authentik unreachable at start-up) is an error.
 */
function logAuthMessage(
  level: "debug" | "info" | "warn" | "error",
  message: string,
  ...details: unknown[]
): void {
  const error = details.find((detail) => detail instanceof Error);
  const rest = details.filter((detail) => detail !== error).map((detail) => String(detail));
  const fields = rest.length > 0 ? { details: rest.join(" ") } : {};
  if (level === "warn" || level === "error") {
    authLogger[level](message, error === undefined ? fields : { ...fields, error });
  } else {
    authLogger[level](message, fields);
  }
}

/**
 * Better Auth, configured for identity only (ADR 0012): usernames, password hashes, sessions.
 * Only this module's infrastructure uses it; everything else goes through IdentityProvider.
 */
/** The provider's settings (the composition root passes `config.oidc`). */
export type OidcSettings = Readonly<{
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
}>;

type CreateAuthOptions = Readonly<{
  db: Database;
  secret: string;
  appUrl: string;
  /** Sign-in with Authentik; absent means passwords only (design doc 69). */
  oidc?: OidcSettings;
}>;

function oidcDiscoveryUrl(issuerUrl: string): string {
  return `${issuerUrl.replace(/\/+$/, "")}/.well-known/openid-configuration`;
}

export function createAuth(options: CreateAuthOptions) {
  const { oidc } = options;
  return betterAuth({
    secret: options.secret,
    baseURL: options.appUrl,
    logger: { log: logAuthMessage },
    database: drizzleAdapter(options.db, {
      provider: "pg",
      // Better Auth's model names → our auth_* tables.
      schema: {
        user: authUsers,
        session: authSessions,
        account: authAccounts,
        verification: authVerifications,
      },
    }),
    emailAndPassword: {
      enabled: true,
      // Nobody signs up through Better Auth directly: registration goes through our
      // registerPlayer use case, with its invite rules.
      disableSignUp: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
    },
    session: {
      expiresIn: 30 * DAY_IN_SECONDS, // design doc 02: 30 days...
      updateAge: DAY_IN_SECONDS, // ...renewed (at most once a day) while in use
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    // Authentik, when it is set up (design doc 69, section 4). A sign-in links to an existing
    // player and never makes one (`disableSignUp` below). A player links themselves from the
    // Account page (a different email is fine, they are signed in), or an admin sets their
    // verified email, and then the provider is trusted to vouch for it: the owner's Authentik
    // has no self-enrollment (open question 9, answered yes).
    ...(oidc === undefined
      ? {}
      : {
          account: {
            // The provider's tokens aren't used after the sign-in; don't keep them readable.
            encryptOAuthTokens: true,
            accountLinking: {
              enabled: true,
              trustedProviders: [EXTERNAL_PROVIDER_ID],
              allowDifferentEmails: true,
            },
          },
        }),
    plugins: [
      username({ minUsernameLength: USERNAME_MIN_LENGTH, maxUsernameLength: USERNAME_MAX_LENGTH }),
      ...(oidc === undefined
        ? []
        : [
            genericOAuth({
              config: [
                {
                  providerId: EXTERNAL_PROVIDER_ID,
                  discoveryUrl: oidcDiscoveryUrl(oidc.issuerUrl),
                  clientId: oidc.clientId,
                  clientSecret: oidc.clientSecret,
                  scopes: ["openid", "email", "profile"],
                  pkce: true,
                  // Fail closed: no issuer or keys in discovery means no sign-in, not an
                  // unchecked ID token.
                  requireIdTokenVerification: true,
                  disableSignUp: true,
                },
              ],
            }),
          ]),
      nextCookies(), // lets our server actions set the session cookie
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

/**
 * Wraps Better Auth so OIDC discovery is retried patiently instead of failing permanently at boot
 * (e.g. after a host reboot where the app starts before Authentik). Password sign-in and sessions
 * always use the base instance immediately; OIDC is attached on demand once discovery succeeds.
 */
export type AuthHandle = Readonly<{
  current: () => Auth;
  ensureExternalReady: () => Promise<Auth | null>;
}>;

const DEFAULT_PROBE_TIMEOUT_MS = 5_000;
const DEFAULT_RETRY_COOLDOWN_MS = 10_000;

type LazyAuthOptions = CreateAuthOptions &
  Readonly<{
    clock: Clock;
    probeTimeoutMs?: number;
    retryCooldownMs?: number;
  }>;

export function createAuthHandle(options: LazyAuthOptions): AuthHandle {
  const {
    db,
    secret,
    appUrl,
    oidc,
    clock,
    probeTimeoutMs = DEFAULT_PROBE_TIMEOUT_MS,
    retryCooldownMs = DEFAULT_RETRY_COOLDOWN_MS,
  } = options;

  const baseAuth = createAuth({ db, secret, appUrl });
  let oidcAuth: Auth | null = null;
  let pendingInitialization: Promise<Auth | null> | null = null;
  let lastFailureAt = Number.NEGATIVE_INFINITY;

  function current(): Auth {
    return oidcAuth ?? baseAuth;
  }

  async function probeAndInitialize(settings: OidcSettings): Promise<Auth | null> {
    const discoveryUrl = oidcDiscoveryUrl(settings.issuerUrl);
    try {
      const response = await fetch(discoveryUrl, {
        method: "GET",
        signal: AbortSignal.timeout(probeTimeoutMs),
      });
      if (!response.ok) {
        authLogger.warn("Authentik discovery not ready yet; will retry", {
          status: response.status,
        });
        lastFailureAt = clock.now().getTime();
        return null;
      }
    } catch (error) {
      authLogger.warn("Authentik discovery not ready yet; will retry", { error });
      lastFailureAt = clock.now().getTime();
      return null;
    }

    const candidate = createAuth({ db, secret, appUrl, oidc: settings });
    const context = await candidate.$context;
    const registered = context.socialProviders.some(
      (provider) => provider.id === EXTERNAL_PROVIDER_ID,
    );
    if (!registered) {
      lastFailureAt = clock.now().getTime();
      return null;
    }
    oidcAuth = candidate;
    authLogger.info("Authentik discovery succeeded");
    return candidate;
  }

  async function ensureExternalReady(): Promise<Auth | null> {
    if (oidc === undefined) return null;
    if (oidcAuth !== null) return oidcAuth;
    if (pendingInitialization !== null) return pendingInitialization;
    if (clock.now().getTime() - lastFailureAt < retryCooldownMs) return null;

    pendingInitialization = probeAndInitialize(oidc).finally(() => {
      pendingInitialization = null;
    });
    return pendingInitialization;
  }

  return { current, ensureExternalReady };
}
