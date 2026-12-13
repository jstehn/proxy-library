// The wiring shared by both composition roots (the Next.js app and the worker).
// This is the ONLY place that creates real implementations (database, clock, ...) and
// hands them to the functions that need them. Each phase adds its module's services here.
import { randomBytes, randomUUID } from "node:crypto";
import { buildCapabilities } from "./capabilities";
import { buildPublicReads, buildReads } from "./reads";
import { makeAccounts } from "@/modules/accounts";
import { drizzleEventRecorder } from "@/modules/activity/infrastructure";
import {
  betterAuthIdentityProvider,
  createAuthHandle,
  cryptoSecretGenerator,
  drizzleAccessTokenRepository,
  drizzleInviteRepository,
  drizzleOAuthRepository,
  drizzlePlayerRepository,
} from "@/modules/accounts/infrastructure";
import { makeCatalog, makeRulingsLookup, makeSaltLookup, PrintingId } from "@/modules/catalog";
import {
  diskArtworkStore,
  diskImageStore,
  drizzleArtworkRepository,
  drizzleCatalogRepository,
  drizzleComprehensiveRulesRepository,
  drizzleEdhrecRepository,
  drizzleCardFeatureStore,
  drizzleEmbeddingRepository,
  drizzleRulingsCacheRepository,
  drizzleSaltCacheRepository,
  drizzleSpellbookRepository,
  drizzleLimitedRatingsRepository,
  drizzleSyncRunRepository,
  httpComprehensiveRulesGateway,
  httpEdhrecGateway,
  httpEdhrecSaltGateway,
  httpImageFetcher,
  diskContentsOverrides,
  httpMtgjsonGateway,
  httpScryfallGateway,
  httpScryfallRulingsGateway,
  httpSpellbookGateway,
  httpSeventeenLandsGateway,
  httpWpnGateway,
  huggingFaceTextEmbedder,
  makeOutsideData,
} from "@/modules/catalog/infrastructure";
import { drizzleCollectionRepository } from "@/modules/collection/infrastructure";
import {
  makeDeckOrganization,
  makeDecks,
  makeDeckSharing,
  makeDeckSnapshots,
  makeProxySheets,
  makeTokenChoices,
} from "@/modules/decks";
import {
  drizzleCardLookup,
  drizzleDeckFolderRepository,
  drizzleDeckRepository,
  drizzleDeckSharing,
  drizzleSnapshotRepository,
  drizzleDeckTokenRepository,
  drizzleChangePreviewRepository,
  pdfLibGuideRenderer,
  pdfLibRenderer,
  readManaSvgGlyphs,
} from "@/modules/decks/infrastructure";
import {
  makeBrowserErrorReporter,
  makeErrorRecorder,
  makeManageErrors,
  makeOperationRecorder,
} from "@/modules/diagnostics";
import { drizzleErrorGroups, drizzleOperationEvents } from "@/modules/diagnostics/infrastructure";
import { makeDrafts } from "@/modules/drafts";
import {
  drizzleDraftCatalog,
  drizzleDraftRepository,
  pgDraftNotifier,
} from "@/modules/drafts/infrastructure";
import { makeInventory } from "@/modules/inventory";
import { drizzleItemRepository, drizzleProductCatalog } from "@/modules/inventory/infrastructure";
import { makePacks } from "@/modules/packs";
import { makeRealCollection, realPrintingIds } from "@/modules/collection/real";
import {
  drizzleRealCollectionRepository,
  sqlPrintingMatcher,
} from "@/modules/collection/infrastructure";
import { makeResetPlayer } from "@/modules/reset";
import { drizzleBoosterSource } from "@/modules/packs/infrastructure";
import { makeStore } from "@/modules/store";
import {
  drizzleMarketPrices,
  drizzlePriceList,
  drizzleStoreLedger,
  drizzleProductValues,
  drizzleStoreSettings,
} from "@/modules/store/infrastructure";
import { makeTrades } from "@/modules/trades";
import {
  drizzleHoldings,
  drizzleTradePlayers,
  drizzleTradeRepository,
} from "@/modules/trades/infrastructure";
import { makeSocial } from "@/modules/social";
import {
  drizzleFriendshipRepository,
  drizzleProfileRepository,
  drizzleShowcaseValidator,
  drizzleSocialPlayerLookup,
} from "@/modules/social/infrastructure";
import { makeWallet } from "@/modules/wallet";
import { makeWishlist } from "@/modules/wishlist";
import { drizzleWishCatalog, drizzleWishRepository } from "@/modules/wishlist/infrastructure";
import { makeReddit } from "@/modules/research";
import { redditHttpGateway } from "@/modules/research/infrastructure";
import { makeYoutube } from "@/modules/research";
import { youtubeiGateway } from "@/modules/research/infrastructure";
import {
  drizzleEconomySettingsRepository,
  drizzlePlayerDirectory,
  drizzleWalletRepository,
} from "@/modules/wallet/infrastructure";
import type { Config } from "@/shared/config";
import {
  createDatabase,
  makeDrizzleUnitOfWork,
  makeSystemService,
  type DbExecutor,
} from "@/shared/db";
import {
  platformFetch,
  withRateLimit,
  withRetry,
  withTimeout,
  withUserAgent,
  type Fetch,
} from "@/shared/http";
import { configureLogging, createLogger } from "@/shared/logger";
import { randomSeed, realSleep, systemClock } from "@/shared/runtime";
import { registerErrorRecorder } from "../error-capture";
import {
  recordHttpEvent,
  recordQueryEvent,
  registerOperationSink,
  setMetricsLogging,
} from "../observability";
import { makeCheckHealth } from "./health";

type CoreOptions = Readonly<{
  /** Set to false in the worker, which never handles interactive OIDC sign-ins. */
  enableOidc?: boolean;
}>;

export function buildCore(config: Config, options: CoreOptions = {}) {
  configureLogging(config.logging);
  setMetricsLogging(config.nodeEnv !== "test");
  const { db, close } = createDatabase(config.databaseUrl, { onQuery: recordQueryEvent });
  const clock = systemClock();

  // Diagnostics (design doc 78) write on a connection of their own, outside every request's
  // transaction: an error in a transaction that rolls back is still stored (invariant 2), and its
  // queries don't count toward the request's timings.
  const diagnosticsDatabase = createDatabase(config.databaseUrl, { max: 1 });
  const diagnosticsUnitOfWork = makeDrizzleUnitOfWork(diagnosticsDatabase.db, (transaction) => ({
    errorGroups: drizzleErrorGroups(transaction),
    operationEvents: drizzleOperationEvents(transaction),
  }));
  const diagnosticsLogger = createLogger("diagnostics");
  const errorRecorder = makeErrorRecorder({
    unitOfWork: diagnosticsUnitOfWork,
    clock,
    logger: diagnosticsLogger,
    build: config.build,
  });
  registerErrorRecorder(errorRecorder);
  const operationRecorder = makeOperationRecorder({
    unitOfWork: diagnosticsUnitOfWork,
    clock,
    logger: diagnosticsLogger,
    build: config.build,
  });
  if (config.nodeEnv !== "test") {
    registerOperationSink((event) => operationRecorder.record(event));
  }
  const manageErrors = makeManageErrors({
    unitOfWork: diagnosticsUnitOfWork,
    clock,
    build: config.build,
  });
  const browserErrors = makeBrowserErrorReporter({
    recorder: errorRecorder,
    clock,
  });

  const auth = createAuthHandle({
    db,
    secret: config.authSecret,
    appUrl: config.appUrl,
    oidc: options.enableOidc === false ? undefined : config.oidc,
    clock,
  });

  // Called at the start of every transaction: builds each module's services so that all
  // of their database work happens inside that one transaction (ADR 0005).
  function servicesFor(transaction: DbExecutor) {
    return {
      system: makeSystemService(transaction),
      players: drizzlePlayerRepository(transaction),
      invites: drizzleInviteRepository(transaction),
      accessTokens: drizzleAccessTokenRepository(transaction),
      oauth: drizzleOAuthRepository(transaction),
      wallets: drizzleWalletRepository(transaction),
      economy: drizzleEconomySettingsRepository(transaction),
      playerDirectory: drizzlePlayerDirectory(transaction),
      catalog: drizzleCatalogRepository(transaction),
      syncRuns: drizzleSyncRunRepository(transaction),
      artwork: drizzleArtworkRepository(transaction),
      edhrec: drizzleEdhrecRepository(transaction),
      spellbook: drizzleSpellbookRepository(transaction),
      limitedRatings: drizzleLimitedRatingsRepository(transaction),
      embeddings: drizzleEmbeddingRepository(transaction),
      cardFeatures: drizzleCardFeatureStore(transaction),
      comprehensiveRules: drizzleComprehensiveRulesRepository(transaction),
      boosters: drizzleBoosterSource(transaction),
      collection: drizzleCollectionRepository(transaction),
      items: drizzleItemRepository(transaction),
      productCatalog: drizzleProductCatalog(transaction),
      priceList: drizzlePriceList(transaction),
      storeLedger: drizzleStoreLedger(transaction),
      marketPrices: drizzleMarketPrices(transaction),
      storeSettings: drizzleStoreSettings(transaction),
      productValues: drizzleProductValues(transaction),
      decks: drizzleDeckRepository(transaction),
      deckFolders: drizzleDeckFolderRepository(transaction),
      cards: drizzleCardLookup(transaction),
      deckTokens: drizzleDeckTokenRepository(transaction),
      deckSharing: drizzleDeckSharing(transaction),
      snapshots: drizzleSnapshotRepository(transaction),
      trades: drizzleTradeRepository(transaction),
      tradePlayers: drizzleTradePlayers(transaction),
      holdings: drizzleHoldings(transaction),
      events: drizzleEventRecorder(transaction),
      drafts: drizzleDraftRepository(transaction),
      draftCatalog: drizzleDraftCatalog(transaction),
      draftNotifier: pgDraftNotifier(transaction),
      realCollection: drizzleRealCollectionRepository(transaction),
      printingMatcher: sqlPrintingMatcher(transaction),
      // A real product's contents are read exactly as inventory reads a game product's.
      productContents: drizzleProductCatalog(transaction),
      wishes: drizzleWishRepository(transaction),
      wishCatalog: drizzleWishCatalog(transaction),
      profiles: drizzleProfileRepository(transaction),
      friendships: drizzleFriendshipRepository(transaction),
      socialPlayers: drizzleSocialPlayerLookup(transaction),
      showcaseValidator: drizzleShowcaseValidator(transaction),
    };
  }

  const unitOfWork = makeDrizzleUnitOfWork(db, servicesFor);

  const accounts = makeAccounts({
    unitOfWork,
    identity: betterAuthIdentityProvider(auth),
    secrets: cryptoSecretGenerator(),
    clock,
    readPlayers: drizzlePlayerRepository(db),
    readAccessTokens: drizzleAccessTokenRepository(db),
  });

  const wallet = makeWallet({ unitOfWork, clock });

  // A polite fetch for outside services (design doc 04, rule 10): identifies us, spaces
  // requests out, and retries temporary failures. Each service gets its own speed limit.
  const timedFetch: Fetch = async (url, init) => {
    const startMs = performance.now();
    let status: number | null = null;
    try {
      const response = await platformFetch(url, init);
      status = response.status;
      return response;
    } finally {
      let host = "unknown";
      try {
        host = new URL(url).host || "unknown";
      } catch {
        // Leave host as "unknown" when URL parsing fails.
      }
      recordHttpEvent({ host, durationMs: performance.now() - startMs, status });
    }
  };
  const userAgent = `ProxyLibrary/1.0 (self-hosted playgroup app; ${config.appUrl})`;
  const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
  const BULK_DOWNLOAD_TIMEOUT_MS = 5 * 60_000;
  const MAX_RETRY_AFTER_MS = 30_000;
  function politeFetch(perSecond: number, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS): Fetch {
    const timedOut = withTimeout(timeoutMs)(timedFetch);
    const withRetries = withRetry({
      attempts: 3,
      sleep: realSleep,
      maxRetryAfterMs: MAX_RETRY_AFTER_MS,
    })(timedOut);
    const limited = withRateLimit({ perSecond, clock, sleep: realSleep })(withRetries);
    return withUserAgent(userAgent)(limited);
  }

  const textEmbedder = huggingFaceTextEmbedder();
  const catalogReads = drizzleCatalogRepository(db);

  const catalog = makeCatalog({
    unitOfWork,
    // Printings owned for real get nightly prices too (design doc 16, section 7).
    extraPricedPrintings: {
      printingIds: async () => (await realPrintingIds(db)).map(PrintingId.of),
    },
    mtgjson: httpMtgjsonGateway(politeFetch(4)),
    contentsOverrides: diskContentsOverrides(config.sealedContentsDir),
    scryfall: httpScryfallGateway(politeFetch(8, BULK_DOWNLOAD_TIMEOUT_MS), config.syncCacheDir),
    images: diskImageStore(config.imageCacheDir),
    imageFetcher: httpImageFetcher(politeFetch(10)),
    // WPN pages one a second; their images come from a CDN (design doc 13, rule 3).
    wpn: httpWpnGateway(politeFetch(1), politeFetch(4)),
    artworkFiles: diskArtworkStore(config.imageCacheDir),
    readImageSource: (printingId) => catalogReads.imageSource(printingId),
    // EDHREC pages one a second (design doc 45, invariant 5).
    edhrec: httpEdhrecGateway(politeFetch(1)),
    spellbook: httpSpellbookGateway(politeFetch(1)),
    // One file per run, by hand (ADR 0032).
    seventeenLands: httpSeventeenLandsGateway(politeFetch(1, BULK_DOWNLOAD_TIMEOUT_MS)),
    comprehensiveRules: httpComprehensiveRulesGateway(politeFetch(1)),
    textEmbedder,
    clock,
    sleep: realSleep,
    logger: createLogger("catalog.sync"),
    syncTime: config.syncTime,
  });

  const seeds = { newSeed: randomSeed };
  const packs = makePacks({ unitOfWork, seeds });
  const inventory = makeInventory({ unitOfWork, clock, seeds });
  const store = makeStore({ unitOfWork, clock });
  const decks = makeDecks({ unitOfWork, clock });
  const deckOrganization = makeDeckOrganization({ unitOfWork, clock });
  const deckSnapshots = makeDeckSnapshots({ unitOfWork, clock });
  const deckSharing = makeDeckSharing({
    unitOfWork,
    clock,
    tokens: { newPublicToken: () => randomBytes(16).toString("base64url") },
  });
  // Token art and "print it" choices for a deck's proxies (design doc 25).
  const chooseToken = makeTokenChoices({ unitOfWork });
  // Proxy PDFs use the large card images, from the catalog's cache (design doc 14, section 3);
  // playtest proxies use the art crops (design doc 22).
  async function cachedImage(
    printingId: string,
    face: "front" | "back",
    size: "large" | "artCrop",
  ) {
    const found = await catalog.imageFor({ printingId: PrintingId.of(printingId), size, face });
    return found.ok ? found.value : null;
  }
  const proxySheet = makeProxySheets({
    images: {
      image: (printingId, face) => cachedImage(printingId, face, "large"),
      artCrop: (printingId, face) => cachedImage(printingId, face, "artCrop"),
    },
    renderer: pdfLibRenderer(),
  });
  const trades = makeTrades({ unitOfWork, clock });
  const drafts = makeDrafts({ unitOfWork, clock, seeds });
  const resetPlayer = makeResetPlayer({ unitOfWork, clock });
  const realCollection = makeRealCollection({ unitOfWork, clock });
  const wishlist = makeWishlist({ unitOfWork, clock });
  const social = makeSocial({ unitOfWork, clock });
  const outsideData = makeOutsideData(clock, timedFetch);
  const saltLookup = makeSaltLookup({
    cache: drizzleSaltCacheRepository(db),
    gateway: httpEdhrecSaltGateway(timedFetch, clock),
    clock,
  });
  const rulingsLookup = makeRulingsLookup({
    cache: drizzleRulingsCacheRepository(db),
    gateway: httpScryfallRulingsGateway(timedFetch),
    clock,
  });
  const youtube = makeYoutube({ gateway: youtubeiGateway(clock) });
  const reddit = makeReddit({
    gateway: redditHttpGateway(clock, {
      fetchFn: timedFetch,
      clientId: config.redditClientId,
      clientSecret: config.redditClientSecret,
      braveSearchApiKey: config.braveSearchApiKey,
      searxngUrl: config.searxngUrl,
    }),
  });

  const reads = buildReads(db);
  const checkHealth = makeCheckHealth({ unitOfWork, clock });

  return {
    config,
    db,
    clock,
    /** Fresh seeds, e.g. for the deck builder's test hands (design doc 19). */
    seeds,
    unitOfWork,
    accounts,
    wallet,
    catalog,
    packs,
    inventory,
    store,
    decks,
    deckSharing,
    deckSnapshots,
    chooseToken,
    proxySheet,
    trades,
    drafts,
    resetPlayer,
    realCollection,
    wishlist,
    social,
    outsideData,
    youtube,
    reddit,
    textEmbedder,
    reads,
    publicReads: buildPublicReads(db),
    capabilities: buildCapabilities({
      db,
      clock,
      reads,
      textEmbedder,
      outsideData,
      saltLookup,
      rulingsLookup,
      seeds,
      appUrl: config.appUrl,
      build: config.build,
      checkHealth,
      newPreviewId: randomUUID,
      previews: drizzleChangePreviewRepository(db),
      accounts,
      catalog,
      decks,
      deckOrganization,
      deckSharing,
      deckSnapshots,
      chooseToken,
      proxySheet,
      guidePdfRenderer: pdfLibGuideRenderer(),
      manaSvgGlyphs: readManaSvgGlyphs,
      drafts,
      inventory,
      packs,
      realCollection,
      reddit,
      resetPlayer,
      social,
      store,
      trades,
      wallet,
      wishlist,
      youtube,
      manageErrors,
      browserErrors,
      loggerFor: createLogger,
    }),
    checkHealth,
    /** Stores thrown errors as error groups (design doc 78); the capture points call it. */
    errorRecorder,
    /** Stores operation outcomes off the request path (design doc 78, step 3). */
    operationRecorder,
    manageErrors,
    /** Stores the errors and operations still queued, then closes both connection pools. */
    close: async () => {
      await Promise.all([errorRecorder.flush(), operationRecorder.flush()]);
      await Promise.all([close(), diagnosticsDatabase.close()]);
    },
  };
}

export type Core = ReturnType<typeof buildCore>;
