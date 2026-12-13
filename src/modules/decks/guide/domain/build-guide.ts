import {
  BRACKET_NAMES,
  formatRules,
  isLand,
  parsePrimer,
  plainInlineText,
  type Bracket,
  type BracketRange,
  type CardRules,
  type DeckCombo,
  type DeckLine,
  type DeckStats,
  type Format,
  type NamedLine,
  type PrimerBlock,
  type StoredDeckProfile,
} from "@/modules/decks/core/client";
import type { OpeningHandOdds } from "@/modules/decks/play/client";
import type { TokenLine } from "@/modules/decks/proxies/client";
import { COLORS, type ManaColor } from "@/shared/mtg";
import type { GuideOptions } from "./guide-options";
import { groupMainLines, GUIDE_ROLE_LABELS, sortedByCost, type RawDeckGroup } from "./group-lines";

export { GUIDE_ROLE_LABELS };

// Builds the canonical, format-agnostic Deck Guide document (design doc 79). Pure.

const FORMAT_NAMES: Readonly<Record<Format, string>> = {
  casual: "Casual",
  standard: "Standard",
  pioneer: "Pioneer",
  modern: "Modern",
  legacy: "Legacy",
  vintage: "Vintage",
  pauper: "Pauper",
  historic: "Historic",
  commander: "Commander",
  brawl: "Brawl",
  oathbreaker: "Oathbreaker",
  limited: "Limited",
};

export type GuideInput = Readonly<{
  deckName: string;
  format: Format;
  ownerName: string;
  lines: readonly DeckLine[];
  rules?: Readonly<Record<string, CardRules>>;
  headings: readonly string[];
  stats: DeckStats;
  targetBracket: Bracket | null;
  estimatedBracket: BracketRange | null;
  profile: StoredDeckProfile | null;
  combos: readonly DeckCombo[];
  tokens: readonly TokenLine[];
  odds: OpeningHandOdds | null;
  generatedAt: Date;
}>;

export type GuideTocEntry = Readonly<{
  id: string;
  title: string;
  level: 1 | 2;
}>;

export type GuideCardEntry = Readonly<{
  anchorId: string;
  quantity: number;
  name: string;
  manaCost: string;
  manaValue: number;
  typeLine: string;
  /** Colors of mana produced by a land (WUBRG+C order); empty for non-lands. */
  producedMana: readonly string[];
  oracleText: string | null;
  printedStats: string | null;
  note: string | null;
}>;

export type GuideDeckGroup = Readonly<{
  id: string;
  title: string;
  cardCount: number;
  lines: readonly GuideCardEntry[];
}>;

export type GuideSection =
  | Readonly<{
      kind: "plan";
      id: string;
      title: string;
      plan: string | null;
      winCons: readonly string[];
      keyCards: readonly NamedLine[];
      mulligan: string | null;
      pilotNotes: string | null;
    }>
  | Readonly<{
      kind: "primer";
      id: string;
      title: string;
      blocks: readonly PrimerBlock[];
      headingIds: readonly string[];
      subheadings: readonly GuideTocEntry[];
    }>
  | Readonly<{
      kind: "combos";
      id: string;
      title: string;
      declared: readonly string[];
      detected: readonly DeckCombo[];
    }>
  | Readonly<{
      kind: "deckList";
      id: string;
      title: string;
      commanders: readonly GuideCardEntry[];
      groups: readonly GuideDeckGroup[];
    }>
  | Readonly<{
      kind: "stats";
      id: string;
      title: string;
      stats: DeckStats;
      format: Format;
      odds: OpeningHandOdds | null;
    }>
  | Readonly<{
      kind: "tokens";
      id: string;
      title: string;
      tokens: readonly TokenLine[];
    }>
  | Readonly<{
      kind: "avoid";
      id: string;
      title: string;
      items: readonly NamedLine[];
    }>;

export type GuideDocument = Readonly<{
  deckName: string;
  format: Format;
  formatLabel: string;
  ownerName: string;
  commanderNames: readonly string[];
  colorIdentity: readonly ManaColor[];
  cardCount: number;
  sideboardCount: number;
  targetBracket: Bracket | null;
  estimatedBracket: BracketRange | null;
  generatedAtIso: string;
  includeToc: boolean;
  toc: readonly GuideTocEntry[];
  sections: readonly GuideSection[];
  /** Lowercase card name -> anchorId in the deck list, for [[Card Name]] links. */
  cardAnchors: ReadonlyMap<string, string>;
}>;

/** Formats an estimated bracket range the same way the deck builder does ("3 (Upgraded)" or "4–5"). */
export function formatEstimatedBracket(range: BracketRange): string {
  return range.low === range.high
    ? `${range.low} (${BRACKET_NAMES[range.low]})`
    : `${range.low}–${range.high}`;
}

/** Deterministic URL-safe slug, deduplicated against a per-document set. */
function makeSlugger() {
  const used = new Set<string>();
  return function slug(text: string, prefix = ""): string {
    const raw = text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const base = `${prefix}${raw === "" ? "section" : raw}`;
    if (!used.has(base)) {
      used.add(base);
      return base;
    }
    let counter = 2;
    while (used.has(`${base}-${counter}`)) counter += 1;
    const unique = `${base}-${counter}`;
    used.add(unique);
    return unique;
  };
}

function deriveColorIdentity(
  lines: readonly DeckLine[],
  rules: Readonly<Record<string, CardRules>> | undefined,
  stats: DeckStats,
): ManaColor[] {
  const commanders = lines.filter((line) => line.board === "commander");
  const sourceLines = commanders.length > 0 ? commanders : lines;
  const present = new Set<ManaColor>();
  if (rules !== undefined) {
    for (const line of sourceLines) {
      const identity = rules[line.oracleId]?.colorIdentity ?? [];
      for (const color of identity) {
        if ((COLORS as readonly string[]).includes(color)) {
          present.add(color as ManaColor);
        }
      }
    }
  }
  if (present.size === 0) {
    for (const color of COLORS) {
      if (stats.pips[color] > 0) present.add(color);
    }
  }
  return COLORS.filter((color) => present.has(color));
}

const MANA_ORDER = ["W", "U", "B", "R", "G", "C"] as const;

function landProducedMana(line: DeckLine): readonly string[] {
  if (!isLand(line.typeLine) || line.producedMana.length === 0) return [];
  const present = new Set(line.producedMana.map((symbol) => symbol.toUpperCase()));
  return MANA_ORDER.filter((symbol) => present.has(symbol));
}

function oracleTextOf(line: DeckLine): string | null {
  const raw =
    line.faceTexts !== undefined && line.faceTexts.length > 0
      ? line.faceTexts
          .map((face) => face.trim())
          .filter((face) => face !== "")
          .join(" // ")
      : (line.text ?? "").trim();
  return raw === "" ? null : raw;
}

/** Builds a complete, deterministic Deck Guide document from deck data and viewer options. */
export function buildGuideDocument(input: GuideInput, options: GuideOptions): GuideDocument {
  const slug = makeSlugger();
  const sections: GuideSection[] = [];
  const toc: GuideTocEntry[] = [];
  const cardAnchors = new Map<string, string>();

  const toEntry = (line: DeckLine): GuideCardEntry => {
    const key = line.name.toLowerCase();
    const existing = cardAnchors.get(key);
    const anchorId = existing ?? slug(line.name, "card-");
    if (existing === undefined) cardAnchors.set(key, anchorId);
    const trimmedNote = line.note?.trim() ?? "";
    const oracleText = options.includeOracleText ? oracleTextOf(line) : null;
    const printedStats =
      options.includeOracleText && line.printedStats !== undefined && line.printedStats !== null
        ? line.printedStats
        : null;
    return {
      anchorId,
      quantity: line.quantity,
      name: line.name,
      manaCost: line.manaCost ?? "",
      manaValue: line.manaValue,
      typeLine: line.typeLine,
      producedMana: landProducedMana(line),
      oracleText,
      printedStats,
      note: options.includeCardNotes && trimmedNote !== "" ? trimmedNote : null,
    };
  };

  // 1. Plan & Profile
  const profile = input.profile?.profile ?? null;
  if (options.includePlan && profile !== null) {
    const planText = profile.plan?.trim() || null;
    const mulliganText = profile.mulligan?.trim() || null;
    const pilotText = profile.pilotNotes?.trim() || null;
    const hasPlan =
      planText !== null ||
      profile.winCons.length > 0 ||
      profile.keyCards.length > 0 ||
      mulliganText !== null ||
      pilotText !== null;
    if (hasPlan) {
      const id = slug("Game Plan");
      sections.push({
        kind: "plan",
        id,
        title: "Game Plan",
        plan: planText,
        winCons: profile.winCons,
        keyCards: profile.keyCards,
        mulligan: mulliganText,
        pilotNotes: pilotText,
      });
      toc.push({ id, title: "Game Plan", level: 1 });
    }
  }

  // 2. Primer
  const primerRaw = input.profile?.primer?.trim() ?? "";
  if (options.includePrimer && primerRaw !== "") {
    const parsedBlocks = parsePrimer(primerRaw);
    // Drop a leading `# <deckName>` title if it duplicates the guide's main title.
    const firstBlock = parsedBlocks[0];
    const blocks =
      firstBlock?.kind === "heading" &&
      firstBlock.level === 1 &&
      plainInlineText(firstBlock.content).trim().toLowerCase() ===
        input.deckName.trim().toLowerCase()
        ? parsedBlocks.slice(1)
        : parsedBlocks;
    if (blocks.length > 0) {
      const id = slug("Primer");
      const headingIds: string[] = [];
      const subheadings: GuideTocEntry[] = [];
      for (const block of blocks) {
        if (block.kind === "heading") {
          const title = plainInlineText(block.content).trim();
          const headingId = slug(title, "primer-");
          headingIds.push(headingId);
          if (block.level <= 2 && title !== "") {
            subheadings.push({ id: headingId, title, level: 2 });
          }
        }
      }
      sections.push({
        kind: "primer",
        id,
        title: "Primer",
        blocks,
        headingIds,
        subheadings,
      });
      toc.push({ id, title: "Primer", level: 1 });
      for (const subheading of subheadings) toc.push(subheading);
    }
  }

  // 3. Combos (declared + detected)
  if (options.includeCombos) {
    const declared = profile?.declaredCombos ?? [];
    const detected = input.combos;
    if (declared.length > 0 || detected.length > 0) {
      const id = slug("Combos");
      sections.push({
        kind: "combos",
        id,
        title: "Combos",
        declared,
        detected,
      });
      toc.push({ id, title: "Combos", level: 1 });
    }
  }

  // 4. Deck List
  const commanders = sortedByCost(input.lines.filter((line) => line.board === "commander")).map(
    toEntry,
  );
  const mainLines = input.lines.filter((line) => line.board === "main");
  const rawGroups: RawDeckGroup[] = groupMainLines(mainLines, options.grouping, input.headings);
  if (options.includeSideboard) {
    const side = sortedByCost(input.lines.filter((line) => line.board === "side"));
    if (side.length > 0) rawGroups.push({ title: "Sideboard", lines: side });
  }
  if (options.includeMaybeboard) {
    const maybe = sortedByCost(input.lines.filter((line) => line.board === "maybe"));
    if (maybe.length > 0) rawGroups.push({ title: "Maybeboard", lines: maybe });
  }
  const deckGroups: GuideDeckGroup[] = rawGroups.map((group) => {
    const entries = group.lines.map(toEntry);
    return {
      id: slug(group.title, "group-"),
      title: group.title,
      cardCount: entries.reduce((sum, entry) => sum + entry.quantity, 0),
      lines: entries,
    };
  });
  if (commanders.length > 0 || deckGroups.length > 0) {
    const id = slug("Deck List");
    sections.push({
      kind: "deckList",
      id,
      title: "Deck List",
      commanders,
      groups: deckGroups,
    });
    toc.push({ id, title: "Deck List", level: 1 });
    for (const group of deckGroups) {
      toc.push({ id: group.id, title: `${group.title} (${group.cardCount})`, level: 2 });
    }
  }

  // 5. At-a-glance Stats
  if (options.includeStats && input.stats.cardCount > 0) {
    const id = slug("Deck Stats");
    sections.push({
      kind: "stats",
      id,
      title: "Deck Stats",
      stats: input.stats,
      format: input.format,
      odds: input.odds,
    });
    toc.push({ id, title: "Deck Stats", level: 1 });
  }

  // 6. Tokens & Emblems
  if (options.includeTokens && input.tokens.length > 0) {
    const id = slug("Tokens");
    sections.push({
      kind: "tokens",
      id,
      title: "Tokens & Emblems",
      tokens: input.tokens,
    });
    toc.push({ id, title: "Tokens & Emblems", level: 1 });
  }

  // 7. Cards to Avoid (opt-in)
  if (options.includeAvoid && profile !== null && profile.avoid.length > 0) {
    const id = slug("Cards to Avoid");
    sections.push({
      kind: "avoid",
      id,
      title: "Cards to Avoid",
      items: profile.avoid,
    });
    toc.push({ id, title: "Cards to Avoid", level: 1 });
  }

  const commanderNames = commanders.map((commander) => commander.name);
  const bracketsApply = formatRules(input.format).bracketsApply;

  return {
    deckName: input.deckName,
    format: input.format,
    formatLabel: FORMAT_NAMES[input.format],
    ownerName: input.ownerName,
    commanderNames,
    colorIdentity: deriveColorIdentity(input.lines, input.rules, input.stats),
    cardCount: input.stats.cardCount,
    sideboardCount: input.stats.sideboardCount,
    targetBracket: bracketsApply ? input.targetBracket : null,
    estimatedBracket: bracketsApply ? input.estimatedBracket : null,
    generatedAtIso: input.generatedAt.toISOString().slice(0, 10),
    includeToc: options.includeToc,
    toc,
    sections,
    cardAnchors,
  };
}
