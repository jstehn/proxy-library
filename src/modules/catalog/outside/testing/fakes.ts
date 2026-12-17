// In-memory fakes for catalog/outside salt & rulings ports (design doc 80). Zero network.
import { err, ok, type Result } from "@/shared/kernel";
import type {
  EdhrecSaltGateway,
  RulingsCacheRepository,
  SaltCacheRepository,
  ScryfallRulingsGateway,
} from "../application/ports";
import type { ScryfallRuling } from "../domain/outside-data";
import {
  saltTop100Threshold,
  type CachedCardRulings,
  type CardSalt,
  type ExternalDataError,
  type SaltTop100Entry,
  type SaltTop100Snapshot,
} from "../domain/salt";

export type InMemoryEdhrecSaltGatewayOptions = Readonly<{
  saltsBySlug?: Readonly<Record<string, number | null>>;
  failingSlugs?: Readonly<Record<string, string>>;
  top100Entries?: readonly SaltTop100Entry[];
  top100Error?: string;
  fetchedAt?: Date;
}>;

/** Fake EDHREC salt gateway backed by a static map; tracks every call for assertions. */
export function inMemoryEdhrecSaltGateway(options: InMemoryEdhrecSaltGatewayOptions = {}): {
  gateway: EdhrecSaltGateway;
  cardCalls: string[];
  top100Calls: number;
} {
  const cardCalls: string[] = [];
  let top100Calls = 0;
  const salts = options.saltsBySlug ?? {};
  const failing = options.failingSlugs ?? {};
  const entries = options.top100Entries ?? [];
  const fetchedAt = options.fetchedAt ?? new Date("2026-12-11T00:00:00Z");

  const gateway: EdhrecSaltGateway = {
    async cardSalt(slug, cardName): Promise<Result<number | null, ExternalDataError>> {
      cardCalls.push(slug);
      const failureReason = failing[slug];
      if (failureReason !== undefined) {
        return err({
          kind: "ExternalDataUnavailable",
          source: "EDHREC",
          subject: cardName,
          reason: failureReason,
        });
      }
      return ok(slug in salts ? salts[slug] : null);
    },

    async top100Salt(): Promise<Result<SaltTop100Snapshot, ExternalDataError>> {
      top100Calls += 1;
      if (options.top100Error !== undefined) {
        return err({
          kind: "ExternalDataUnavailable",
          source: "EDHREC",
          subject: "Top 100 Salt",
          reason: options.top100Error,
        });
      }
      return ok({
        threshold: saltTop100Threshold(entries),
        entries,
        fetchedAt,
      });
    },
  };

  return {
    gateway,
    cardCalls,
    get top100Calls() {
      return top100Calls;
    },
  };
}

/** Fake Postgres salt cache repository backed by an in-memory Map. */
export function inMemorySaltCacheRepository(
  initialCards: readonly CardSalt[] = [],
  initialTop100: SaltTop100Snapshot | null = null,
): SaltCacheRepository & Readonly<{ upsertBatchCalls: number }> {
  const cards = new Map<string, CardSalt>(initialCards.map((entry) => [entry.oracleId, entry]));
  let top100: SaltTop100Snapshot | null = initialTop100;
  let upsertBatchCalls = 0;

  return {
    get upsertBatchCalls() {
      return upsertBatchCalls;
    },
    async findCardsByOracleIds(oracleIds) {
      const found = new Map<string, CardSalt>();
      for (const oracleId of oracleIds) {
        const entry = cards.get(oracleId);
        if (entry !== undefined) found.set(oracleId, entry);
      }
      return found;
    },
    async upsertCardSalts(entries) {
      if (entries.length === 0) return;
      upsertBatchCalls += 1;
      for (const entry of entries) {
        cards.set(entry.oracleId, entry);
      }
    },
    async getTop100() {
      return top100;
    },
    async replaceTop100(snapshot) {
      top100 = snapshot;
    },
  };
}

export type InMemoryScryfallRulingsGatewayOptions = Readonly<{
  rulingsByScryfallId?: Readonly<Record<string, readonly ScryfallRuling[]>>;
  failingScryfallIds?: Readonly<Record<string, string>>;
}>;

/** Fake Scryfall rulings gateway backed by a static map; tracks every call for assertions. */
export function inMemoryScryfallRulingsGateway(
  options: InMemoryScryfallRulingsGatewayOptions = {},
): {
  gateway: ScryfallRulingsGateway;
  calls: string[];
} {
  const calls: string[] = [];
  const byId = options.rulingsByScryfallId ?? {};
  const failing = options.failingScryfallIds ?? {};

  const gateway: ScryfallRulingsGateway = {
    async rulingsForCard(scryfallId, cardName) {
      calls.push(scryfallId);
      const failureReason = failing[scryfallId];
      if (failureReason !== undefined) {
        return err({
          kind: "ExternalDataUnavailable",
          source: "Scryfall",
          subject: cardName,
          reason: failureReason,
        });
      }
      return ok(byId[scryfallId] ?? []);
    },
  };

  return { gateway, calls };
}

/** Fake Postgres rulings cache repository backed by an in-memory Map. */
export function inMemoryRulingsCacheRepository(
  initial: readonly CachedCardRulings[] = [],
): RulingsCacheRepository {
  const entries = new Map<string, CachedCardRulings>(
    initial.map((entry) => [entry.oracleId, entry]),
  );

  return {
    async findByOracleIds(oracleIds) {
      const found = new Map<string, CachedCardRulings>();
      for (const oracleId of oracleIds) {
        const entry = entries.get(oracleId);
        if (entry !== undefined) found.set(oracleId, entry);
      }
      return found;
    },
    async upsertRulingsBatch(batch) {
      for (const entry of batch) {
        entries.set(entry.oracleId, entry);
      }
    },
  };
}
