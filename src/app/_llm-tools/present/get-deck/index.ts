import {
  extractPrimerSection,
  listPrimerSections,
  type DeckOverview,
  type DeckView,
  type ManaBasePlanWithCastability,
  type OverviewParts,
} from "@/modules/decks";
import { landReasonText, landTargetReasonText } from "@/app/decks/labels";
import { heuristicProvenance, moneyOrNull } from "../../tool";
import { dedupeCardText, makeKnownCardSet, projectFields } from "../../token-budget";
import { compactMoneyFields, stripProvenance } from "../money";

import { castTable } from "../cast-table";
import { compactDeckPayload } from "./compact";
import { fullDeckPayload } from "./full";
import type { GetDeckAnswer, PresentInput } from "./input";
export type { GetDeckAnswer, PresentInput } from "./input";

// What get_deck says (design doc 61, section 5a); these functions only reshape what the
// capabilities answered, and never query.

/** The parts of the overview this request reads, so a plain call stays cheap. */
export function overviewPartsFor(input: PresentInput): OverviewParts {
  if (input.primerSection !== undefined) return { profile: true };
  if (input.cards !== undefined) return {};
  const full = input.view === "full";
  const wants = (name: string) => input.include.includes(name);
  return {
    profile: true,
    tokens: full || wants("tokens"),
    sources: full || wants("sources"),
    odds: full || wants("odds"),
  };
}

/** get_deck's answer for the model: the deck, plus whatever extra sections were asked for. */
export function presentGetDeck(answer: GetDeckAnswer, request: PresentInput): unknown {
  if (answer.unchanged === true) {
    return { unchanged: true };
  }
  const { overview } = answer;
  if (request.primerSection !== undefined) {
    return primerSectionPayload(overview, request.primerSection);
  }
  // Oracle text is asked for with `includeText` or with include: ["text"].
  const input = {
    ...request,
    includeText: request.includeText || request.include.includes("text"),
  };
  const knownCards = makeKnownCardSet(input.knownCards);
  const extras = extraSectionsPayload(answer, input);
  if (answer.revisionDiff !== undefined) {
    const diff = answer.revisionDiff;
    return {
      deck: { id: overview.view.deck.id, name: overview.view.deck.name },
      sinceFingerprint: diff.sinceFingerprint,
      fingerprint: diff.fingerprint,
      ...(diff.added.length > 0 ? { added: diff.added } : {}),
      ...(diff.removed.length > 0 ? { removed: diff.removed } : {}),
      ...(diff.changed.length > 0 ? { changed: diff.changed } : {}),
      ...(diff.metadataUpdated > 0 ? { metadataUpdated: diff.metadataUpdated } : {}),
      ...extras,
    };
  }
  const fallbackNote = answer.sinceFingerprintNotFound
    ? { sinceFingerprintStatus: "not_in_history" as const }
    : {};
  if (input.fields !== undefined && input.fields.length > 0 && input.cards === undefined) {
    const requestedBoards = input.boards && input.boards.length > 0 ? input.boards : null;
    const shownLines = requestedBoards
      ? overview.view.lines.filter((line) => requestedBoards.includes(line.board))
      : overview.view.lines;
    return {
      deck: { id: overview.view.deck.id, name: overview.view.deck.name },
      fingerprint: overview.fingerprint,
      cards: shownLines.map((line) => {
        const ownedGame = overview.view.deck.usesRealCards
          ? Math.max(0, line.owned - line.ownedReal)
          : line.owned;
        const fullText =
          line.faceTexts !== undefined && line.faceTexts.length > 1
            ? line.faceTexts.join("\n//\n")
            : line.text;
        return projectFields(
          {
            name: line.name,
            board: line.board,
            quantity: line.quantity,
            mv: line.manaValue,
            manaValue: line.manaValue,
            manaCost: line.manaCost,
            typeLine: line.typeLine,
            heading: line.heading,
            note: line.note,
            tags: line.tags,
            role: line.role,
            owned: line.owned,
            ownedGame,
            ownedReal: line.ownedReal,
            priceCents: line.priceCents,
            cheapestPriceCents: line.cheapestPriceCents,
            salt: answer.saltByOracleId?.get(line.oracleId) ?? null,
            text: dedupeCardText(line.name, fullText, knownCards),
          },
          input.fields,
        );
      }),
      ...extras,
    };
  }
  if (input.cards !== undefined) {
    const details = compactMoneyFields(
      deckCardDetails(overview.view, input.cards, knownCards, input.fields, answer.saltByOracleId),
    ) as Record<string, unknown>;
    return { ...details, ...extras };
  }
  const full = fullDeckPayload(overview, input);
  if (input.view === "full") {
    const result = compactMoneyFields(full) as Record<string, unknown>;
    return { ...result, ...fallbackNote, ...extras };
  }
  // Compact view budgets extras into page 0 and leaves continuation pages as pure card lines.
  const payload = compactDeckPayload(
    overview,
    input,
    full,
    (input.cursor ?? 0) === 0 ? { ...fallbackNote, ...extras } : {},
  );
  return compactMoneyFields(payload);
}

/** Focused primer response when `primerSection` is passed: just the primer (or one `##` section). */
function primerSectionPayload(overview: DeckOverview, section: string): Record<string, unknown> {
  const primer = (overview.profile?.primer ?? "").trim();
  const primerSections = listPrimerSections(primer);
  const trimmed = section.trim();
  const body = trimmed.toLowerCase() === "all" ? primer : extractPrimerSection(primer, trimmed);
  return {
    deck: { id: overview.view.deck.id, name: overview.view.deck.name },
    primerSection: trimmed,
    primer: body,
    primerSections,
  };
}

/** Extra top-level sections attached alongside the deck (and budgeted into page 0). */
function extraSectionsPayload(
  answer: Exclude<GetDeckAnswer, { unchanged: true }>,
  input: PresentInput,
): Record<string, unknown> {
  const extras: Record<string, unknown> = {};
  if (answer.facts !== undefined) {
    // The audit's whole-deck score is for the builder's screens; the tool shows the facts only.
    const facts = Object.fromEntries(
      Object.entries(answer.facts.report).filter(([name]) => name !== "score"),
    );
    extras.facts = compactMoneyFields({
      ...facts,
      roleCards: answer.facts.roleCards,
      ...(answer.facts.bracketWithMaybe ? { bracketWithMaybe: answer.facts.bracketWithMaybe } : {}),
    });
  }
  if (answer.commanderCast !== undefined) extras.commanderCast = castTable(answer.commanderCast);
  if (answer.signals !== undefined) extras.signals = answer.signals;
  if (answer.manaPlan !== undefined) extras.manaPlan = manaPlanPayload(answer.manaPlan);
  if (input.include.includes("primer") && answer.overview.profile) {
    extras.primer = answer.overview.profile.primer ?? "";
  }
  if (answer.analyzers !== undefined) {
    for (const [name, payload] of Object.entries(answer.analyzers)) {
      extras[name] = payload;
    }
  }
  return extras;
}

/** Full detail for the named cards in the deck (get_deck's `cards` input). */
function deckCardDetails(
  view: DeckView,
  names: readonly string[],
  knownCards: ReadonlySet<string>,
  fields?: readonly string[],
  saltByOracleId?: ReadonlyMap<string, number | null>,
): Record<string, unknown> {
  const notInDeck: string[] = [];
  const cards = names.flatMap((query) => {
    const needle = query.trim().toLowerCase();
    const matches = view.lines.filter((line) => {
      const fullName = line.name.toLowerCase();
      return (
        fullName === needle ||
        fullName.split(" // ").some((face) => face === needle) ||
        line.oracleId === query
      );
    });
    if (matches.length === 0) notInDeck.push(query);
    return matches.map((line) => {
      const fullText =
        line.faceTexts !== undefined && line.faceTexts.length > 1
          ? line.faceTexts.join("\n//\n")
          : line.text;
      const ownedGame = view.deck.usesRealCards
        ? Math.max(0, line.owned - line.ownedReal)
        : line.owned;
      const detail: Record<string, unknown> = {
        name: line.name,
        board: line.board,
        quantity: line.quantity,
        ...(line.heading !== null ? { heading: line.heading } : {}),
        ...(line.note !== null ? { note: line.note } : {}),
        ...((line.tags ?? []).length > 0 ? { tags: line.tags } : {}),
        ...(line.role ? { role: line.role } : {}),
        ...(line.pinned ? { pinned: true } : {}),
        mv: line.manaValue,
        manaCost: line.manaCost,
        typeLine: line.typeLine,
        ...(line.printedStats ? { stats: line.printedStats } : {}),
        text: dedupeCardText(line.name, fullText, knownCards) ?? "",
        ...(line.keywords.length > 0 ? { keywords: line.keywords } : {}),
        ...(line.isGameChanger ? { isGameChanger: true } : {}),
        oracleId: line.oracleId,
        printingId: line.printingId,
        owned: line.owned,
        ownedGame,
        ownedReal: line.ownedReal,
        free: line.free,
        ...(saltByOracleId?.has(line.oracleId)
          ? { salt: saltByOracleId.get(line.oracleId) ?? null }
          : {}),
        ...(line.otherDecks.length > 0
          ? {
              otherDecks: line.otherDecks.map((use) => ({
                deckId: use.deckId,
                name: use.name,
                quantity: use.quantity,
              })),
            }
          : {}),
        price: moneyOrNull(line.priceCents),
        cheapestPrice: moneyOrNull(line.cheapestPriceCents),
      };
      return fields && fields.length > 0 ? projectFields(detail, fields) : detail;
    });
  });
  return {
    deck: { id: view.deck.id, name: view.deck.name },
    cards,
    ...(notInDeck.length > 0 ? { notInDeck } : {}),
  };
}

/** The mana-base skeleton (mana_base_skeleton's answer), prices as plain cents. */
function manaPlanPayload(plan: ManaBasePlanWithCastability): unknown {
  const describeLand = (land: (typeof plan.add)[number]) => ({
    name: land.card.name,
    quantity: land.quantity,
    kind: land.card.isBasicLand ? "basic" : land.card.priceCents === null ? "owned" : "store",
    tapped: land.tapped,
    why: land.reasons.map(landReasonText),
    alsoIn: land.card.alsoIn,
  });
  const struggling = (list: typeof plan.castability.before.struggling) =>
    list.slice(0, 8).map((s) => ({
      name: s.name,
      manaCost: s.manaCost,
      castOnCurvePct: Math.round(s.castOnCurvePct * 100),
      bottleneckColor: s.bottleneckColor,
    }));
  return compactMoneyFields(
    stripProvenance({
      provenance: heuristicProvenance("mana-curve & pip-share heuristic", ["card text", "edhrec"]),
      outputKind: "skeleton",
      lands: plan.lands,
      landTarget: plan.landTarget.lands,
      landTargetWhy: plan.landTarget.reasons.map(landTargetReasonText),
      over: plan.over,
      sources: plan.sources.map((source) => ({
        color: source.color,
        have: source.have,
        target: source.target,
        mostOfItInOneCost: source.heaviestCost,
      })),
      add: plan.add.map(describeLand),
      considerBuying: plan.considerBuying.map((land) => ({
        ...describeLand(land),
        price: moneyOrNull(land.card.priceCents),
      })),
      castability: {
        averageBeforePct: Math.round(plan.castability.before.averageCastOnCurvePct * 100),
        averageAfterPct: Math.round(plan.castability.after.averageCastOnCurvePct * 100),
        strugglingBefore: struggling(plan.castability.before.struggling),
        strugglingAfter: struggling(plan.castability.after.struggling),
      },
    }),
  );
}
