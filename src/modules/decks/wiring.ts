import type { Actor } from "@/modules/accounts";
import { printingCards, type SaltLookupService } from "@/modules/catalog";
import type { DbExecutor } from "@/shared/db";
import { ok, pick, type Clock, type Logger, type UserId } from "@/shared/kernel";
import {
  makeStartDeck,
  makeListDecks,
  withFeatures,
  combosForDeck,
  getDeckProfile,
  publicDeckProfile,
  updateDeckPrimer,
  updateDeckProfile,
  addDeckSource,
  deckView,
  decksFor,
  listDeckSources,
} from "@/modules/decks/core";
import { deckForViewer, deckViewForViewer, publicDeck } from "@/modules/decks/sharing";
import { makeDeckFacts, makeDeckOverview } from "@/modules/decks/overview";
import { makeRunDeckAnalyzers } from "@/modules/decks/analysis";
import { makeDeckGuide, type GuidePdfRenderer, type ManaGlyphPath } from "@/modules/decks/guide";
import {
  makeDeckPlanEdits,
  makeDeckSearch,
  makeDeckManaPlan,
  budgetReplacements,
  candidatePool,
  makeFindReplacements,
  similarCards,
  auditDeckView,
  manaBasePlan,
  searchCatalogQueries,
  searchForDeck,
  semanticSearchCatalog,
  semanticSearchForDeck,
} from "@/modules/decks/building";
import { makeProxyDeck, deckTokenLines, publicDeckTokens } from "@/modules/decks/proxies";
import {
  makeDeckCombos,
  makeEdhrecResearch,
  makeDeckSignals,
  makeSearchSignals,
  checkOwnedCards,
  deckSignalCards,
  findCard,
  findCards,
  ownedSignalCards,
} from "@/modules/decks/scoring";
import { makeDrawSample } from "@/modules/decks/play";
import { makePreviewCastCurves } from "./preview-curves";
import type { DeckOrganizationUseCases, Decks } from "@/modules/decks/core";
import type { DeckSharing } from "@/modules/decks/sharing";
import {
  deckChangePreview,
  deckViewAfterChanges,
  makeDeckPreviews,
  makeSwapCards,
  makeTakeFromDeck,
  type DeckSnapshots,
  type PreviewRepository,
} from "@/modules/decks/changes";
import type { makeProxySheets, makeTokenChoices } from "@/modules/decks/proxies";
import { DeckId } from "@/modules/decks/core/client";

// The decks module's capabilities (ADR 0026), built from its use cases and queries. The app's
// composition root (src/server/composition/capabilities.ts) calls this once and spreads the result.

type EdhrecReader = Parameters<typeof makeEdhrecResearch>[0]["fetchCommander"];
type CombosReader = Parameters<typeof makeDeckCombos>[0]["fetchCombos"];

export type DeckWiringDependencies = Readonly<{
  db: DbExecutor;
  clock: Clock;
  guidePdfRenderer: GuidePdfRenderer;
  manaSvgGlyphs: () => Promise<ReadonlyMap<string, ManaGlyphPath>>;
  textEmbedder: (texts: readonly string[]) => Promise<number[][]>;
  outsideData: Readonly<{
    fetchEdhrecCommander: EdhrecReader;
    fetchSpellbookCombos: CombosReader;
  }>;
  saltLookup?: SaltLookupService;
  decks: Decks;
  deckOrganization: DeckOrganizationUseCases;
  deckSharing: DeckSharing;
  deckSnapshots: DeckSnapshots;
  chooseToken: ReturnType<typeof makeTokenChoices>;
  proxySheet: ReturnType<typeof makeProxySheets>;
  previews: PreviewRepository;
  newPreviewId: () => string;
  /** A logger for one part of the module, named by its scope (`decks.previews`). */
  loggerFor: (scope: string) => Logger;
}>;

export function wireDeckCapabilities(dependencies: DeckWiringDependencies) {
  const { db, clock, textEmbedder, outsideData, decks, deckOrganization, previews, newPreviewId } =
    dependencies;
  const { deckSharing, deckSnapshots, chooseToken, proxySheet } = dependencies;

  // The readers several capabilities share, each written once.
  const readDeck = (userId: UserId, deckId: number) => deckView(db, userId, deckId);
  const readPlan = async (userId: UserId, deckId: number) =>
    (await getDeckProfile(db, userId, deckId))?.profile ?? null;
  const ownedChecks = (userId: UserId, names: readonly string[]) =>
    checkOwnedCards(db, userId, names);

  const previewCastCurves = makePreviewCastCurves({
    readDeck,
    readPlan,
    afterView: (userId, view, changes) => deckViewAfterChanges(db, userId, view, changes),
    addFeatures: (lines) => withFeatures(db, lines),
  });

  return {
    listDecks: makeListDecks({ decksFor: (userId) => decksFor(db, userId) }),
    deckOverview: makeDeckOverview({
      deckView: (actor, deckId) => deckView(db, actor.userId, deckId),
      viewableDeckView: (actor, deckId) => deckViewForViewer(db, actor.userId, deckId),
      combosFor: (oracleIds) => combosForDeck(db, oracleIds),
      printingCards: (printingIds) => printingCards(db, printingIds),
      tokenLines: (deckId, makers) => deckTokenLines(db, deckId, makers),
      sources: (actor, deckId) => listDeckSources(db, actor.userId, deckId),
      profile: (actor, deckId) => getDeckProfile(db, actor.userId, deckId),
    }),
    deckPreviews: makeDeckPreviews({
      previews,
      clock,
      logger: dependencies.loggerFor("decks.previews"),
      newPreviewId,
      findCards: async (names) => {
        const found = await findCards(db, names);
        return new Map([...found].map(([name, card]) => [name, card.oracleId]));
      },
      deckView: readDeck,
      changePreview: (userId, deckId, changes, preloadedView) =>
        deckChangePreview(db, userId, deckId, changes, preloadedView),
      castCurves: (userId, deckId, changes, preloaded) =>
        previewCastCurves(userId, deckId, changes, preloaded),
      profile: readPlan,
      applyChanges: (actor, input) =>
        decks.applyChanges(actor, { ...input, deckId: DeckId.of(input.deckId) }),
    }),
    edhrec: makeEdhrecResearch({
      fetchCommander: outsideData.fetchEdhrecCommander,
      deckView: readDeck,
      profile: readPlan,
      ownedChecks,
    }),
    deckCombos: makeDeckCombos({
      fetchCombos: outsideData.fetchSpellbookCombos,
      deckView: readDeck,
      profile: readPlan,
      ownedChecks,
    }),
    drawSample: makeDrawSample({
      deckView: async (userId, deckId) => {
        const view = await readDeck(userId, deckId);
        return view && { ...view, lines: await withFeatures(db, view.lines) };
      },
      addFeatures: (lines) => withFeatures(db, lines),
      profile: readPlan,
      clock,
    }),
    startDeck: makeStartDeck(decks),
    deckPlanEdits: makeDeckPlanEdits({
      clock,
      updateProfile: (userId, deckId, patch, now) =>
        updateDeckProfile(db, userId, deckId, patch, now),
      updatePrimer: (userId, deckId, input, now) =>
        updateDeckPrimer(db, userId, deckId, input, now),
      addSource: (userId, deckId, source, now) => addDeckSource(db, userId, deckId, source, now),
    }),
    // The deck-changing commands the builder and the tools use (each checks its own rules).
    deckEdits: {
      ...pick(
        decks,
        "createDeck",
        "createDeckFromCards",
        "copyDeck",
        "deleteDeck",
        "updateDeck",
        "addCards",
        "setEntry",
        "setEntryDetails",
        "setEntryNote",
        "setEntryHeading",
        "moveEntry",
        "importList",
        "replaceList",
        "choosePrinting",
        "renameHeading",
        "orderHeadings",
      ),
      ...pick(deckSnapshots, "saveSnapshot", "restoreSnapshot", "deleteSnapshot"),
      ...pick(deckOrganization, "createFolder", "renameFolder", "deleteFolder", "organizeDeck"),
    },
    deckSharing: pick(
      deckSharing,
      "setVisibility",
      "enablePublicLink",
      "rotatePublicLink",
      "revokePublicLink",
      "postComment",
      "deleteComment",
    ),
    chooseToken,
    proxySheet,
    proxyDeck: makeProxyDeck({
      deckView: readDeck,
      printingCards: (printingIds) => printingCards(db, printingIds),
      tokenLines: (deckId, makers) => deckTokenLines(db, deckId, makers),
    }),
    ...makeDeckGuide({
      clock,
      pdfRenderer: dependencies.guidePdfRenderer,
      manaSvgGlyphs: dependencies.manaSvgGlyphs,
      viewedDeck: (actor, deckId) => deckForViewer(db, actor, deckId),
      publicDeck: (token) => publicDeck(db, token),
      profileForViewer: (actor, deckId) => getDeckProfile(db, actor.userId, deckId),
      publicProfile: (token) => publicDeckProfile(db, token),
      tokenLines: (deckId, makers) => deckTokenLines(db, deckId, makers),
      publicTokenLines: (token, makers) => publicDeckTokens(db, token, makers),
      combosFor: (oracleIds) => combosForDeck(db, oracleIds),
    }),
    swapCards: makeSwapCards({
      deckView: readDeck,
      applyChanges: (actor, input) =>
        decks.applyChanges(actor, { ...input, deckId: DeckId.of(input.deckId) }),
    }),
    takeFromDeck: makeTakeFromDeck({
      deckView: readDeck,
      setEntry: (actor, input) =>
        decks.setEntry(actor, { ...input, deckId: DeckId.of(input.deckId) }),
    }),
    deckFacts: makeDeckFacts({ audit: (view) => auditDeckView(db, view) }),
    deckAnalyzers: makeRunDeckAnalyzers({ saltLookup: dependencies.saltLookup }),
    deckSignals: makeDeckSignals({
      signalCards: (userId, deckId) => deckSignalCards(db, userId, deckId),
    }),
    deckManaPlan: makeDeckManaPlan({ plan: (userId, deckId) => manaBasePlan(db, userId, deckId) }),
    checkOwnedCards: async (actor: Actor, request: { names: readonly string[] }) =>
      ok(await ownedChecks(actor.userId, request.names)),
    replacements: makeFindReplacements({
      findCard: (nameOrId) => findCard(db, nameOrId),
      similar: (userId, deckId, oracleId) =>
        similarCards(candidatePool(db, userId), deckId, oracleId),
      budget: (userId, deckId, options) =>
        budgetReplacements(candidatePool(db, userId), deckId, options),
      profile: readPlan,
    }),
    deckSearch: makeDeckSearch({
      searchForDeck: (userId, request) =>
        searchForDeck(db, userId, {
          deckId: request.deckId,
          queries: request.queries,
          where: request.where,
          perQuery: request.perQuery,
          maxPriceCents: request.maxPriceCents,
        }),
      searchCatalogQueries: (userId, request) =>
        searchCatalogQueries(db, userId, {
          queries: request.queries,
          where: request.where,
          perQuery: request.perQuery,
          maxPriceCents: request.maxPriceCents,
        }),
      semantic: (userId, deckId, request) =>
        semanticSearchForDeck(db, textEmbedder, userId, deckId, request),
      semanticCatalog: (userId, request) =>
        semanticSearchCatalog(db, textEmbedder, userId, request),
      profile: readPlan,
    }),
    searchSignals: makeSearchSignals({
      ownedCards: (userId, search) => ownedSignalCards(db, userId, search),
    }),
  };
}
