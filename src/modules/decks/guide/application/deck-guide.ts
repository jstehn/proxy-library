import type { Actor } from "@/modules/accounts";
import {
  bracketReport,
  deckStats,
  formatRules,
  isPlayed,
  type DeckCombo,
  type DeckNotFound,
  type DeckView,
  type StoredDeckProfile,
} from "@/modules/decks/core/client";
import { library, openingHandOdds } from "@/modules/decks/play/client";
import type { TokenLine } from "@/modules/decks/proxies/client";
import { err, ok, type Clock, type Result } from "@/shared/kernel";
import { buildGuideDocument, type GuideDocument } from "../domain/build-guide";
import { safeGuideFileName, type GuideOptions } from "../domain/guide-options";
import { renderGuideHtml, type ManaGlyphPath } from "../domain/render-html";
import type { GuidePdfRenderer } from "./ports";

// Deck guide use cases (design doc 79): loads the deck for any viewer who may see it (owner,
// shared playgroup viewer, or public link visitor) and builds the GuideDocument or bookmarked PDF.

export type GuideTokenMaker = Readonly<{
  oracleId: string;
  printingId: string;
  name: string;
  board: DeckView["lines"][number]["board"];
}>;

export type ViewedDeckRecord = Readonly<{
  view: DeckView;
  ownerName: string;
}>;

export type DeckGuideDependencies = Readonly<{
  clock: Clock;
  pdfRenderer: GuidePdfRenderer;
  /** Vector glyph paths from `mana.svg` so HTML embeds only the SVG symbols used on the page. */
  manaSvgGlyphs?: () => Promise<ReadonlyMap<string, ManaGlyphPath>>;
  /** Loads a deck for an authenticated viewer (owner or shared playgroup), or null. */
  viewedDeck(actor: Actor, deckId: number): Promise<ViewedDeckRecord | null>;
  /** Loads a deck for an unauthenticated/public link visitor by token, or null. */
  publicDeck(token: string): Promise<ViewedDeckRecord | null>;
  profileForViewer(actor: Actor, deckId: number): Promise<StoredDeckProfile | null>;
  publicProfile(token: string): Promise<StoredDeckProfile | null>;
  tokenLines(deckId: number, makers: readonly GuideTokenMaker[]): Promise<TokenLine[]>;
  publicTokenLines(token: string, makers: readonly GuideTokenMaker[]): Promise<TokenLine[]>;
  combosFor(oracleIds: readonly string[]): Promise<readonly DeckCombo[] | undefined>;
}>;

export type RenderedGuidePdf = Readonly<{
  fileName: string;
  bytes: Uint8Array;
}>;

export type RenderedGuideHtml = Readonly<{
  fileName: string;
  html: string;
}>;

function makersOf(view: DeckView): GuideTokenMaker[] {
  return view.lines.map((line) => ({
    oracleId: line.oracleId,
    printingId: line.printingId,
    name: line.name,
    board: line.board,
  }));
}

function assembleDocument(
  record: ViewedDeckRecord,
  profile: StoredDeckProfile | null,
  tokens: readonly TokenLine[],
  combos: readonly DeckCombo[] | undefined,
  options: GuideOptions,
  generatedAt: Date,
): GuideDocument {
  const { view, ownerName } = record;
  const { deck, lines } = view;
  const stats = deckStats(lines);
  const rules = formatRules(deck.format);
  const bracket = rules.bracketsApply ? bracketReport(view, combos) : null;
  const deckLibrary = library(lines);
  const odds =
    deckLibrary.length > 0
      ? openingHandOdds(deckLibrary, {
          onTheDraw: false,
          freeMulligan: rules.freeFirstMulligan,
        })
      : null;

  return buildGuideDocument(
    {
      deckName: deck.name,
      format: deck.format,
      ownerName,
      lines,
      rules: view.rules,
      headings: deck.headings,
      stats,
      targetBracket: deck.targetBracket,
      estimatedBracket: bracket?.estimate.range.high ?? null,
      profile,
      combos: combos ?? [],
      tokens,
      odds,
      generatedAt,
    },
    options,
  );
}

export function makeDeckGuide(dependencies: DeckGuideDependencies) {
  const {
    clock,
    pdfRenderer,
    manaSvgGlyphs,
    viewedDeck,
    publicDeck,
    profileForViewer,
    publicProfile,
    tokenLines,
    publicTokenLines,
    combosFor,
  } = dependencies;

  async function loadWithParts(
    record: ViewedDeckRecord | null,
    options: GuideOptions,
    loaders: Readonly<{
      loadProfile: () => Promise<StoredDeckProfile | null>;
      loadTokens: (makers: readonly GuideTokenMaker[]) => Promise<TokenLine[]>;
    }>,
  ): Promise<Result<GuideDocument, DeckNotFound>> {
    if (record === null) return err({ kind: "DeckNotFound" });

    const { view } = record;
    const bracketsApply = formatRules(view.deck.format).bracketsApply;
    const playedOracleIds = view.lines
      .filter((line) => isPlayed(line.board))
      .map((line) => line.oracleId);
    const needsProfile =
      options.includePlan || options.includePrimer || options.includeCombos || options.includeAvoid;

    const [profile, tokens, combos] = await Promise.all([
      needsProfile ? loaders.loadProfile() : Promise.resolve(null),
      options.includeTokens ? loaders.loadTokens(makersOf(view)) : Promise.resolve([]),
      bracketsApply && (options.includeCombos || options.includeStats)
        ? combosFor(playedOracleIds)
        : Promise.resolve(undefined),
    ]);

    return ok(assembleDocument(record, profile, tokens, combos, options, clock.now()));
  }

  async function deckGuide(
    actor: Actor,
    deckId: number,
    options: GuideOptions,
  ): Promise<Result<GuideDocument, DeckNotFound>> {
    const record = await viewedDeck(actor, deckId);
    return loadWithParts(record, options, {
      loadProfile: () => profileForViewer(actor, deckId),
      loadTokens: (makers) => tokenLines(deckId, makers),
    });
  }

  async function publicDeckGuide(
    token: string,
    options: GuideOptions,
  ): Promise<Result<GuideDocument, DeckNotFound>> {
    const record = await publicDeck(token);
    return loadWithParts(record, options, {
      loadProfile: () => publicProfile(token),
      loadTokens: (makers) => publicTokenLines(token, makers),
    });
  }

  async function renderDeckGuidePdf(
    actor: Actor,
    deckId: number,
    options: GuideOptions,
  ): Promise<Result<RenderedGuidePdf, DeckNotFound>> {
    const loaded = await deckGuide(actor, deckId, options);
    if (!loaded.ok) return loaded;
    const bytes = await pdfRenderer.render(loaded.value, options.paper);
    return ok({ fileName: safeGuideFileName(loaded.value.deckName, "pdf"), bytes });
  }

  async function renderPublicDeckGuidePdf(
    token: string,
    options: GuideOptions,
  ): Promise<Result<RenderedGuidePdf, DeckNotFound>> {
    const loaded = await publicDeckGuide(token, options);
    if (!loaded.ok) return loaded;
    const bytes = await pdfRenderer.render(loaded.value, options.paper);
    return ok({ fileName: safeGuideFileName(loaded.value.deckName, "pdf"), bytes });
  }

  async function renderDeckGuideHtml(
    actor: Actor,
    deckId: number,
    options: GuideOptions,
  ): Promise<Result<RenderedGuideHtml, DeckNotFound>> {
    const loaded = await deckGuide(actor, deckId, options);
    if (!loaded.ok) return loaded;
    const glyphPaths = manaSvgGlyphs !== undefined ? await manaSvgGlyphs() : undefined;
    return ok({
      fileName: safeGuideFileName(loaded.value.deckName, "html"),
      html: renderGuideHtml(loaded.value, { glyphPaths }),
    });
  }

  async function renderPublicDeckGuideHtml(
    token: string,
    options: GuideOptions,
  ): Promise<Result<RenderedGuideHtml, DeckNotFound>> {
    const loaded = await publicDeckGuide(token, options);
    if (!loaded.ok) return loaded;
    const glyphPaths = manaSvgGlyphs !== undefined ? await manaSvgGlyphs() : undefined;
    return ok({
      fileName: safeGuideFileName(loaded.value.deckName, "html"),
      html: renderGuideHtml(loaded.value, { glyphPaths }),
    });
  }

  return {
    deckGuide,
    publicDeckGuide,
    renderDeckGuidePdf,
    renderPublicDeckGuidePdf,
    renderDeckGuideHtml,
    renderPublicDeckGuideHtml,
  };
}
