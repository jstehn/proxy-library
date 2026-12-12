// Drizzle repositories for cached EDHREC salt scores and Scryfall rulings (design doc 80).
import { asc, inArray } from "drizzle-orm";
import type { DbExecutor } from "@/shared/db";
import type { RulingsCacheRepository, SaltCacheRepository } from "../application/ports";
import {
  saltTop100Threshold,
  type CachedCardRulings,
  type CardSalt,
  type SaltTop100Snapshot,
} from "../domain/salt";
import { edhrecCardSalt, edhrecSaltTop100, scryfallCardRulings } from "./schema";

export function drizzleSaltCacheRepository(db: DbExecutor): SaltCacheRepository {
  return {
    async findCardsByOracleIds(
      oracleIds: readonly string[],
    ): Promise<ReadonlyMap<string, CardSalt>> {
      if (oracleIds.length === 0) return new Map();
      const rows = await db
        .select()
        .from(edhrecCardSalt)
        .where(inArray(edhrecCardSalt.oracleId, [...oracleIds]));
      return new Map(
        rows.map((row) => [
          row.oracleId,
          {
            oracleId: row.oracleId,
            cardName: row.cardName,
            slug: row.slug,
            salt: row.salt,
            fetchedAt: row.fetchedAt,
          },
        ]),
      );
    },

    async upsertCardSalt(entry: CardSalt): Promise<void> {
      await db
        .insert(edhrecCardSalt)
        .values({
          oracleId: entry.oracleId,
          cardName: entry.cardName,
          slug: entry.slug,
          salt: entry.salt,
          fetchedAt: entry.fetchedAt,
        })
        .onConflictDoUpdate({
          target: edhrecCardSalt.oracleId,
          set: {
            cardName: entry.cardName,
            slug: entry.slug,
            salt: entry.salt,
            fetchedAt: entry.fetchedAt,
          },
        });
    },

    async getTop100(): Promise<SaltTop100Snapshot | null> {
      const rows = await db.select().from(edhrecSaltTop100).orderBy(asc(edhrecSaltTop100.rank));
      if (rows.length === 0) return null;
      const entries = rows.map((row) => ({
        rank: row.rank,
        cardName: row.cardName,
        slug: row.slug,
        oracleId: row.oracleId,
        salt: row.salt,
      }));
      return {
        threshold: saltTop100Threshold(entries),
        entries,
        fetchedAt: rows[0].fetchedAt,
      };
    },

    async replaceTop100(snapshot: SaltTop100Snapshot): Promise<void> {
      await db.delete(edhrecSaltTop100);
      if (snapshot.entries.length === 0) return;
      await db.insert(edhrecSaltTop100).values(
        snapshot.entries.map((entry) => ({
          rank: entry.rank,
          cardName: entry.cardName,
          slug: entry.slug,
          oracleId: entry.oracleId,
          salt: entry.salt,
          fetchedAt: snapshot.fetchedAt,
        })),
      );
    },
  };
}

export function drizzleRulingsCacheRepository(db: DbExecutor): RulingsCacheRepository {
  return {
    async findByOracleIds(
      oracleIds: readonly string[],
    ): Promise<ReadonlyMap<string, CachedCardRulings>> {
      if (oracleIds.length === 0) return new Map();
      const rows = await db
        .select()
        .from(scryfallCardRulings)
        .where(inArray(scryfallCardRulings.oracleId, [...oracleIds]));
      return new Map(
        rows.map((row) => [
          row.oracleId,
          {
            oracleId: row.oracleId,
            rulings: row.rulingsJson,
            fetchedAt: row.fetchedAt,
          },
        ]),
      );
    },

    async upsertRulings(entry: CachedCardRulings): Promise<void> {
      await db
        .insert(scryfallCardRulings)
        .values({
          oracleId: entry.oracleId,
          rulingsJson: entry.rulings,
          fetchedAt: entry.fetchedAt,
        })
        .onConflictDoUpdate({
          target: scryfallCardRulings.oracleId,
          set: {
            rulingsJson: entry.rulings,
            fetchedAt: entry.fetchedAt,
          },
        });
    },
  };
}
