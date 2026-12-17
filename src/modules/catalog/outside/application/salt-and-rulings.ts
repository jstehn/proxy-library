// Cached EDHREC salt and Scryfall rulings lookups with DI (design doc 80 §6).
import type { Clock } from "@/shared/kernel";
import { commanderSlug } from "../domain/edhrec";
import type { ScryfallRuling } from "../domain/outside-data";
import {
  clampSalt,
  isCacheFresh,
  SALT_CARD_TTL_MS,
  SALT_TOP100_TTL_MS,
  SCRYFALL_RULINGS_TTL_MS,
  type CachedCardRulings,
  type CardSalt,
  type ExternalDataError,
  type SaltTop100Snapshot,
} from "../domain/salt";
import type {
  EdhrecSaltGateway,
  RulingsCacheRepository,
  SaltCacheRepository,
  ScryfallRulingsGateway,
} from "./ports";

export type SaltCardRequest = Readonly<{
  oracleId: string;
  cardName: string;
}>;

export type SaltBatchResult = Readonly<{
  salts: ReadonlyMap<string, CardSalt>;
  errors: readonly ExternalDataError[];
}>;

export type SaltTop100Result = Readonly<{
  snapshot: SaltTop100Snapshot | null;
  error: ExternalDataError | null;
}>;

export type SaltLookupDependencies = Readonly<{
  cache: SaltCacheRepository;
  gateway: EdhrecSaltGateway;
  clock: Clock;
}>;

export type SaltLookupService = Readonly<{
  getCardSalts(
    cards: readonly SaltCardRequest[],
    options?: Readonly<{ cacheOnly?: boolean }>,
  ): Promise<SaltBatchResult>;
  getTop100Salt(options?: Readonly<{ cacheOnly?: boolean }>): Promise<SaltTop100Result>;
}>;

const MAX_SALT_FETCH_CONCURRENCY = 6;

async function mapWithConcurrency<Item, Output>(
  items: readonly Item[],
  concurrency: number,
  work: (item: Item) => Promise<Output>,
): Promise<Output[]> {
  const results = new Array<Output>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex;
        nextIndex += 1;
        results[index] = await work(items[index]);
      }
    }),
  );
  return results;
}

/** Build a cached EDHREC salt lookup service (7d per-card TTL, 24h Top 100 TTL). */
export function makeSaltLookup(dependencies: SaltLookupDependencies): SaltLookupService {
  const { cache, gateway, clock } = dependencies;

  async function getCardSalts(
    cards: readonly SaltCardRequest[],
    options?: Readonly<{ cacheOnly?: boolean }>,
  ): Promise<SaltBatchResult> {
    const unique = new Map<string, SaltCardRequest>();
    for (const card of cards) {
      if (!unique.has(card.oracleId)) unique.set(card.oracleId, card);
    }
    if (unique.size === 0) return { salts: new Map(), errors: [] };

    const now = clock.now();
    const cached = await cache.findCardsByOracleIds([...unique.keys()]);
    const salts = new Map<string, CardSalt>();
    const errors: ExternalDataError[] = [];
    const missingOrStale: SaltCardRequest[] = [];

    for (const [oracleId, card] of unique) {
      const existing = cached.get(oracleId);
      if (existing !== undefined && isCacheFresh(existing.fetchedAt, now, SALT_CARD_TTL_MS)) {
        salts.set(oracleId, existing);
      } else {
        if (existing !== undefined) salts.set(oracleId, existing);
        missingOrStale.push(card);
      }
    }

    if (options?.cacheOnly === true || missingOrStale.length === 0) {
      return { salts, errors };
    }

    const outcomes = await mapWithConcurrency(
      missingOrStale,
      MAX_SALT_FETCH_CONCURRENCY,
      async (card) => {
        const slug = commanderSlug(card.cardName);
        const fetched = await gateway.cardSalt(slug, card.cardName);
        return { card, slug, fetched };
      },
    );

    const entriesToStore: CardSalt[] = [];
    for (const { card, slug, fetched } of outcomes) {
      if (!fetched.ok) {
        errors.push(fetched.error);
        continue;
      }
      const entry: CardSalt = {
        oracleId: card.oracleId,
        cardName: card.cardName,
        slug,
        salt: clampSalt(fetched.value),
        fetchedAt: clock.now(),
      };
      entriesToStore.push(entry);
      salts.set(card.oracleId, entry);
    }

    if (entriesToStore.length > 0) {
      await cache.upsertCardSalts(entriesToStore);
    }

    return { salts, errors };
  }

  async function getTop100Salt(
    options?: Readonly<{ cacheOnly?: boolean }>,
  ): Promise<SaltTop100Result> {
    const now = clock.now();
    const cached = await cache.getTop100();
    if (cached !== null && isCacheFresh(cached.fetchedAt, now, SALT_TOP100_TTL_MS)) {
      return { snapshot: cached, error: null };
    }
    if (options?.cacheOnly === true) {
      return { snapshot: cached, error: null };
    }

    const fetched = await gateway.top100Salt();
    if (!fetched.ok) {
      return { snapshot: cached, error: fetched.error };
    }
    await cache.replaceTop100(fetched.value);
    return { snapshot: fetched.value, error: null };
  }

  return { getCardSalts, getTop100Salt };
}

export type RulingsCardRequest = Readonly<{
  oracleId: string;
  scryfallId: string;
  cardName: string;
}>;

export type RulingsBatchResult = Readonly<{
  rulingsByOracleId: ReadonlyMap<string, readonly ScryfallRuling[]>;
  errors: readonly ExternalDataError[];
}>;

export type RulingsLookupDependencies = Readonly<{
  cache: RulingsCacheRepository;
  gateway: ScryfallRulingsGateway;
  clock: Clock;
}>;

export type RulingsLookupService = Readonly<{
  getRulingsForCards(
    cards: readonly RulingsCardRequest[],
    options?: Readonly<{ maxPerCard?: number; cacheOnly?: boolean }>,
  ): Promise<RulingsBatchResult>;
}>;

function sortRecentRulings(
  rulings: readonly ScryfallRuling[],
  maxPerCard: number,
): readonly ScryfallRuling[] {
  return [...rulings]
    .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt))
    .slice(0, maxPerCard);
}

/** Build a cached Scryfall rulings lookup service (24h TTL, most-recent first). */
export function makeRulingsLookup(dependencies: RulingsLookupDependencies): RulingsLookupService {
  const { cache, gateway, clock } = dependencies;

  async function getRulingsForCards(
    cards: readonly RulingsCardRequest[],
    options?: Readonly<{ maxPerCard?: number; cacheOnly?: boolean }>,
  ): Promise<RulingsBatchResult> {
    const maxPerCard = options?.maxPerCard ?? 2;
    const unique = new Map<string, RulingsCardRequest>();
    for (const card of cards) {
      if (!unique.has(card.oracleId)) unique.set(card.oracleId, card);
    }
    if (unique.size === 0) return { rulingsByOracleId: new Map(), errors: [] };

    const now = clock.now();
    const cached = await cache.findByOracleIds([...unique.keys()]);
    const rulingsByOracleId = new Map<string, readonly ScryfallRuling[]>();
    const errors: ExternalDataError[] = [];
    const missingOrStale: RulingsCardRequest[] = [];

    for (const [oracleId, card] of unique) {
      const existing = cached.get(oracleId);
      if (
        existing !== undefined &&
        isCacheFresh(existing.fetchedAt, now, SCRYFALL_RULINGS_TTL_MS)
      ) {
        rulingsByOracleId.set(oracleId, sortRecentRulings(existing.rulings, maxPerCard));
      } else {
        if (existing !== undefined) {
          rulingsByOracleId.set(oracleId, sortRecentRulings(existing.rulings, maxPerCard));
        }
        missingOrStale.push(card);
      }
    }

    if (options?.cacheOnly === true || missingOrStale.length === 0) {
      return { rulingsByOracleId, errors };
    }

    const rulingsToStore: CachedCardRulings[] = [];
    for (const card of missingOrStale) {
      const fetched = await gateway.rulingsForCard(card.scryfallId, card.cardName);
      if (!fetched.ok) {
        errors.push(fetched.error);
        continue;
      }
      rulingsToStore.push({
        oracleId: card.oracleId,
        rulings: fetched.value,
        fetchedAt: clock.now(),
      });
      rulingsByOracleId.set(card.oracleId, sortRecentRulings(fetched.value, maxPerCard));
    }

    if (rulingsToStore.length > 0) {
      await cache.upsertRulingsBatch(rulingsToStore);
    }

    return { rulingsByOracleId, errors };
  }

  return { getRulingsForCards };
}
