import type { Clock, Result, UnitOfWork } from "@/shared/kernel";
import type { CardFacts, CardIdentity } from "@/shared/mtg";
import type { EdhrecCommanderPage } from "../domain/edhrec";
import type { CardGameTotals } from "../domain/limited-ratings";
import type { ScryfallRuling } from "../domain/outside-data";
import type {
  CachedCardRulings,
  CardSalt,
  ExternalDataError,
  SaltTop100Snapshot,
} from "../domain/salt";
import type { SpellbookTwoCardCombo } from "../domain/spellbook";

// Ports: what the outside-data area needs from outside (design docs 52, 53 and 60).

export interface EdhrecGateway {
  /** Fetch and Zod-parse one commander's EDHREC page, or null on 404. */
  commanderPage(slug: string): Promise<EdhrecCommanderPage | null>;
}

export interface EdhrecRepository {
  /** Commanders to refresh: those in player decks/precons first, then enabled sets, missing or stale. */
  commandersToSync(
    staleBefore: Date,
    limit: number,
  ): Promise<ReadonlyArray<{ oracleId: string; name: string }>>;
  /** Resolve card names to oracle_ids in our catalog. */
  resolveOracleIdsByName(names: readonly string[]): Promise<ReadonlyMap<string, string>>;
  /** Upsert commander metadata and replace its card entries atomically. */
  saveCommanderData(
    commanderOracleId: string,
    slug: string,
    status: "ok" | "not_found",
    totalDecks: number,
    entries: ReadonlyArray<{ cardOracleId: string; inclusionRate: number; synergy: number }>,
    fetchedAt: Date,
  ): Promise<void>;
}

/** Commander Spellbook bulk two-card combo feed (design doc 52, ADR 0025). */
export interface SpellbookGateway {
  fetchTwoCardCombos(): Promise<readonly SpellbookTwoCardCombo[]>;
}

export interface SpellbookRepository {
  lastSyncedAt(): Promise<Date | null>;
  replaceTwoCardCombos(combos: readonly SpellbookTwoCardCombo[], syncedAt: Date): Promise<void>;
}

/** The 17Lands event a dump covers: Premier Draft has the most games. */
export type LimitedFormat = "PremierDraft" | "TradDraft";

/** 17Lands' public game data dumps (design doc 77, ADR 0032). */
export interface SeventeenLandsGateway {
  /** One set's per-card totals, or null when 17Lands has no dump for that set and format. */
  gameInHandTotals(
    expansion: string,
    format: LimitedFormat,
  ): Promise<readonly CardGameTotals[] | null>;
}

/** One card's limited rating in one set, ready to save. */
export type LimitedRatingRow = Readonly<{
  oracleId: string;
  gamesInHand: number;
  winRateInHand: number;
}>;

export interface LimitedRatingsRepository {
  /** 17Lands card names (front faces) to oracle ids: the set's own printings first, then any. */
  resolveOracleIds(setCode: string, names: readonly string[]): Promise<ReadonlyMap<string, string>>;
  /** Replaces one set's ratings. */
  replaceSetRatings(
    setCode: string,
    rows: readonly LimitedRatingRow[],
    syncedAt: Date,
  ): Promise<void>;
}

/** Local text embedding model adapter (design doc 53, #58). */
export type TextEmbedder = (texts: readonly string[]) => Promise<number[][]>;

export type CardTextToEmbed = Pick<CardIdentity, "oracleId"> &
  Pick<CardFacts, "name" | "typeLine" | "text">;

export type CardEmbeddingRow = Readonly<{
  oracleId: string;
  model: string;
  textVersion: number;
  embedding: number[];
  updatedAt: Date;
}>;

export interface EmbeddingRepository {
  listMissingOrStale(
    model: string,
    textVersion: number,
    limit?: number,
  ): Promise<CardTextToEmbed[]>;
  upsertBatch(rows: readonly CardEmbeddingRow[]): Promise<void>;
}

/** Fetch EDHREC per-card salt scores and the Top 100 salt list (design doc 80). */
export interface EdhrecSaltGateway {
  cardSalt(slug: string, cardName: string): Promise<Result<number | null, ExternalDataError>>;
  top100Salt(): Promise<Result<SaltTop100Snapshot, ExternalDataError>>;
}

/** Postgres cache for EDHREC per-card salt (7d TTL) and Top 100 salt list (24h TTL). */
export interface SaltCacheRepository {
  findCardsByOracleIds(oracleIds: readonly string[]): Promise<ReadonlyMap<string, CardSalt>>;
  upsertCardSalts(entries: readonly CardSalt[]): Promise<void>;
  getTop100(): Promise<SaltTop100Snapshot | null>;
  replaceTop100(snapshot: SaltTop100Snapshot): Promise<void>;
}

/** Fetch Scryfall rulings for a printing (design doc 80). */
export interface ScryfallRulingsGateway {
  rulingsForCard(
    scryfallId: string,
    cardName: string,
  ): Promise<Result<readonly ScryfallRuling[], ExternalDataError>>;
}

/** Postgres cache for Scryfall card rulings (24h TTL). */
export interface RulingsCacheRepository {
  findByOracleIds(oracleIds: readonly string[]): Promise<ReadonlyMap<string, CachedCardRulings>>;
  upsertRulingsBatch(entries: readonly CachedCardRulings[]): Promise<void>;
}

/** What the outside syncs read and write. Each repository is optional: a host may leave one out. */
export type OutsideServices = {
  edhrec?: EdhrecRepository;
  spellbook?: SpellbookRepository;
  embeddings?: EmbeddingRepository;
  limitedRatings?: LimitedRatingsRepository;
};

export type OutsideDependencies = {
  unitOfWork: UnitOfWork<OutsideServices>;
  edhrec?: EdhrecGateway;
  spellbook?: SpellbookGateway;
  seventeenLands?: SeventeenLandsGateway;
  textEmbedder?: TextEmbedder;
  clock: Clock;
};
