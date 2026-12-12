// Pure domain types and helpers for EDHREC salt scores and cached Scryfall rulings (design doc 80).
import type { ScryfallRuling } from "./outside-data";

/** Per-card salt barely moves; cache for 7 days. */
export const SALT_CARD_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Top 100 salt list and Scryfall rulings cache for 24 hours. */
export const SALT_TOP100_TTL_MS = 24 * 60 * 60 * 1000;
export const SCRYFALL_RULINGS_TTL_MS = 24 * 60 * 60 * 1000;

export const MAX_SALT_SCORE = 4;

export type CardSalt = Readonly<{
  oracleId: string;
  cardName: string;
  slug: string;
  /** Community salt vote on a 0–4 scale, or null when EDHREC has no score for the card. */
  salt: number | null;
  fetchedAt: Date;
}>;

export type SaltTop100Entry = Readonly<{
  rank: number;
  cardName: string;
  slug: string;
  oracleId: string | null;
  salt: number;
}>;

export type SaltTop100Snapshot = Readonly<{
  /** Score of the lowest-ranked card in the Top 100 (roughly the 100th card). */
  threshold: number;
  entries: readonly SaltTop100Entry[];
  fetchedAt: Date;
}>;

export type CachedCardRulings = Readonly<{
  oracleId: string;
  rulings: readonly ScryfallRuling[];
  fetchedAt: Date;
}>;

export type ExternalDataSource = "EDHREC" | "Scryfall";

export type ExternalDataError = Readonly<{
  kind: "ExternalDataUnavailable";
  source: ExternalDataSource;
  /** Card name or resource name (e.g. "Dockside Extortionist" or "Top 100 Salt"). */
  subject: string;
  reason: string;
}>;

/** Clamp a raw salt score to [0, 4] rounded to 2 decimal places, or null if not finite. */
export function clampSalt(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const bounded = Math.max(0, Math.min(MAX_SALT_SCORE, value));
  return Math.round(bounded * 100) / 100;
}

/** True when a cached record fetched at `fetchedAt` is still within `ttlMs` of `now`. */
export function isCacheFresh(fetchedAt: Date, now: Date, ttlMs: number): boolean {
  return now.getTime() - fetchedAt.getTime() < ttlMs;
}

/** Lowest salt score in a Top 100 list (the threshold to enter the Top 100), or 0 when empty. */
export function saltTop100Threshold(entries: readonly SaltTop100Entry[]): number {
  if (entries.length === 0) return 0;
  let minimum = entries[0].salt;
  for (const entry of entries) {
    if (entry.salt < minimum) minimum = entry.salt;
  }
  return minimum;
}

/** Format an external-data error so it always names both the data source and the card/subject. */
export function formatExternalDataError(error: ExternalDataError): string {
  return `${error.source} lookup failed for "${error.subject}": ${error.reason}`;
}
