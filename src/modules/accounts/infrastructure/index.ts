// Real implementations of the accounts ports. Only composition roots import this file.
export { createAuthHandle } from "./better-auth";
export type { Auth } from "./better-auth";
export { betterAuthIdentityProvider } from "./better-auth-identity-provider";
export { cryptoSecretGenerator } from "./crypto-secret-generator";
export {
  drizzleAccessTokenRepository,
  drizzleInviteRepository,
  drizzleOAuthRepository,
  drizzlePlayerRepository,
} from "./drizzle-repositories";
export { hasSessionCookie } from "./session-cookie";
