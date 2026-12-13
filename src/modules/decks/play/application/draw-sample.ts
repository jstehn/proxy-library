import { createHash } from "node:crypto";
import {
  formatRules,
  commanderOnlyProfile,
  effectiveManaValue,
  isPlayed,
  type DeckPlan,
  parseCost,
} from "@/modules/decks/core/client";
import { err, ok, seededRng, type Clock, type Result, type UserId } from "@/shared/kernel";
import { type CardFacts } from "@/shared/mtg";
import type { DeckLine, DeckView, DeckNotFound } from "@/modules/decks/core/client";
import { COMMANDER_KEEP, dealHand, MAX_MULLIGANS } from "../domain/opening-hand/hand";
import { library, OPENING_HAND } from "../domain/opening-hand/library";
import { simulateOpeningHands } from "../domain/goldfish";
import { simulateCasting, type CastCurve, type CastTarget } from "../domain/cast-by-turn";
import type { CardFeatures } from "@/modules/catalog";

// A few shuffled opening hands from a deck, the odds of a good start over many trials, and the
// chance of casting a card by each turn: the one capability behind `draw_sample` and the builder.

/** What the simulator reads from a deck line: a saved `DeckLine` or a line made for a preview. */
export type CastLine = Pick<
  DeckLine,
  | "oracleId"
  | "printingId"
  | "board"
  | "quantity"
  | "name"
  | "typeLine"
  | "manaValue"
  | "manaCost"
  | "keywords"
  | "roles"
  | "producedMana"
>;

/** The deck lines with what the catalog's card features say about mana (ramp, tapped lands). */
export type CastDeckView = Omit<DeckView, "lines"> &
  Readonly<{
    lines: readonly (CastLine &
      Partial<Pick<CardFeatures, "tapMana" | "entersTapped" | "landFetch">>)[];
  }>;

export type DrawSampleReaders = Readonly<{
  deckView(userId: UserId, deckId: number): Promise<CastDeckView | null>;
  addFeatures?(lines: readonly DeckView["lines"][number][]): Promise<CastDeckView["lines"]>;
  profile(userId: UserId, deckId: number): Promise<DeckPlan | null>;
  clock: Clock;
}>;

/** What to cast: a card name, or this word for the deck's commander. */
export const COMMANDER_WORD = "commander";

export type CastRequest = Readonly<{
  userId: UserId;
  deckId: number;
  /** Card names, or "commander" for the deck's commander. */
  cards: readonly string[];
  onTheDraw: boolean;
  /** The last turn of the curve (1 to 10). */
  lastTurn: number;
  runs: number;
  seed?: string;
  /** Already-loaded view (e.g. from `deckOverview`), so `get_deck` doesn't query `deckView` twice. */
  view?: DeckView;
  /** Already-loaded profile, when known, to skip a duplicate `getDeckProfile` query. */
  profile?: DeckPlan | null;
}>;

/** What `castCurvesOf` needs beyond the deck itself (a `CastRequest` without the lookup). */
export type CastCurvesOfRequest = Omit<CastRequest, "userId" | "deckId">;

export type DrawSampleRequest = Readonly<{
  userId: UserId;
  deckId: number;
  hands: number;
  drawNext: number;
  trials: number;
  /** Cards to give the cast-by-turn curve for; none leaves it out. */
  cast?: readonly string[];
  onTheDraw?: boolean;
  lastTurn?: number;
  seed?: string;
}>;

export type SampleCard = Readonly<Pick<CardFacts, "name" | "typeLine"> & { manaCost: string }>;

/** The measured chance of casting each card by each turn, cumulative. */
export type CastReport = Readonly<{
  runs: number;
  /** Half the 95% interval, in percentage points, worst case. */
  marginPct: number;
  onTheDraw: boolean;
  cards: readonly Readonly<{
    card: string;
    /** Percent chance of having cast it by turn 1, 2, … */
    byTurnPct: readonly number[];
    medianTurn: number | null;
    /** Why the runs that failed by the last turn did, e.g. "not drawn 12%". */
    misses: string;
  }>[];
}>;

export type DrawSample = Readonly<{
  deckId: number;
  samples: readonly Readonly<{ hand: SampleCard[]; nextDraws: SampleCard[] }>[];
  odds: Readonly<{
    trials: number;
    keepablePct: number;
    turn3LandPct: number;
    earlyRampPct: number;
  }>;
  cast?: CastReport;
}>;

export type DeckTooSmall = Readonly<{ kind: "DeckTooSmall"; minimum: number }>;
export type CastCardNotInDeck = Readonly<{ kind: "CastCardNotInDeck"; name: string }>;
export type CastFailure = DeckNotFound | DeckTooSmall | CastCardNotInDeck;

const MISS_WORDS = { notDrawn: "not drawn", tooLittleMana: "too little mana" } as const;

export function makeDrawSample(readers: DrawSampleReaders) {
  async function drawSample(request: DrawSampleRequest): Promise<Result<DrawSample, CastFailure>> {
    const { userId, deckId } = request;
    const [view, profile] = await Promise.all([
      readers.deckView(userId, deckId),
      request.cast !== undefined ? readers.profile(userId, deckId) : Promise.resolve(null),
    ]);
    if (view === null) return err({ kind: "DeckNotFound" });

    const cards = library(view.lines);
    if (cards.length < OPENING_HAND) return err({ kind: "DeckTooSmall", minimum: OPENING_HAND });

    const lineByOracle = new Map(view.lines.map((line) => [line.oracleId, line]));
    const rng = seededRng(request.seed ?? `${deckId}:${readers.clock.now().getTime()}`);
    const compact = (card: (typeof cards)[number]): SampleCard => {
      const line = lineByOracle.get(card.oracleId);
      return { name: card.name, manaCost: line?.manaCost ?? "", typeLine: line?.typeLine ?? "" };
    };

    const freeMulligan = formatRules(view.deck.format).freeFirstMulligan;
    const samples: { hand: SampleCard[]; nextDraws: SampleCard[] }[] = [];
    for (let handNumber = 0; handNumber < request.hands; handNumber++) {
      const dealt = dealHand(cards, rng, freeMulligan);
      samples.push({
        hand: dealt.hand.map(compact),
        nextDraws: dealt.library.slice(0, request.drawNext).map(compact),
      });
    }

    const sim = simulateOpeningHands(cards, {
      rng: seededRng(request.seed ?? `sim-${view.deck.id}`),
      trials: request.trials,
      freeMulligan,
    });
    const odds = {
      trials: sim.trials,
      keepablePct: sim.keepableRatePct,
      turn3LandPct: sim.turn3LandDropPct,
      earlyRampPct: sim.earlyRampInHandPct,
    };
    if (request.cast === undefined) return ok({ deckId, samples, odds });

    const cast = castCurvesOf(view, profile, {
      cards: request.cast,
      onTheDraw: request.onTheDraw ?? false,
      lastTurn: request.lastTurn ?? 10,
      runs: request.trials,
      ...(request.seed !== undefined ? { seed: request.seed } : {}),
    });
    return cast.ok ? ok({ deckId, samples, odds, cast: cast.value }) : cast;
  }

  /** "What is the chance I can cast these cards by turn 1, 2, …?" (bootstrapped from seeded runs). */
  async function castCurves(request: CastRequest): Promise<Result<CastReport, CastFailure>> {
    const loadView = async (): Promise<CastDeckView | null> => {
      if (request.view !== undefined && readers.addFeatures !== undefined) {
        return { ...request.view, lines: await readers.addFeatures(request.view.lines) };
      }
      return readers.deckView(request.userId, request.deckId);
    };
    const [view, profile] = await Promise.all([
      loadView(),
      request.profile !== undefined
        ? Promise.resolve(request.profile)
        : readers.profile(request.userId, request.deckId),
    ]);
    if (view === null) return err({ kind: "DeckNotFound" });
    return castCurvesOf(view, profile, request);
  }

  return { drawSample, castCurves };
}

const CAST_CURVE_CACHE_MAX = 128;
const castCurveCache = new Map<string, Result<CastReport, CastFailure>>();

function castCurveCacheKey(
  view: CastDeckView,
  profile: DeckPlan | null,
  request: CastCurvesOfRequest,
): string {
  const hash = createHash("sha256");
  hash.update(
    JSON.stringify({
      deckId: view.deck.id,
      format: view.deck.format,
      lines: view.lines.map((line) => [
        line.board,
        line.oracleId,
        line.quantity,
        line.name,
        line.manaCost,
        line.manaValue,
        line.typeLine,
        line.keywords,
        line.roles,
        line.producedMana,
        line.tapMana,
        line.entersTapped,
        line.landFetch,
      ]),
      profile,
      cards: request.cards,
      onTheDraw: request.onTheDraw,
      lastTurn: request.lastTurn,
      runs: request.runs,
      seed: request.seed ?? "",
    }),
  );
  return hash.digest("hex");
}

function getCachedCastCurve(key: string): Result<CastReport, CastFailure> | undefined {
  const cached = castCurveCache.get(key);
  if (cached === undefined) return undefined;
  castCurveCache.delete(key);
  castCurveCache.set(key, cached);
  return cached;
}

function setCachedCastCurve(key: string, result: Result<CastReport, CastFailure>): void {
  if (castCurveCache.has(key)) {
    castCurveCache.delete(key);
  } else if (castCurveCache.size >= CAST_CURVE_CACHE_MAX) {
    const oldest = castCurveCache.keys().next().value;
    if (oldest !== undefined) castCurveCache.delete(oldest);
  }
  castCurveCache.set(key, result);
}

/**
 * The same curves for a deck already in hand, saved or not (a preview's "after" deck). Pure: it
 * reads nothing, so a given deck, seed and run count always give the same report.
 */
export function castCurvesOf(
  view: CastDeckView,
  profile: DeckPlan | null,
  request: CastCurvesOfRequest,
): Result<CastReport, CastFailure> {
  const cacheKey = castCurveCacheKey(view, profile, request);
  const cached = getCachedCastCurve(cacheKey);
  if (cached !== undefined) return cached;

  const cards = library(view.lines);
  if (cards.length < OPENING_HAND) {
    const failure = err({ kind: "DeckTooSmall" as const, minimum: OPENING_HAND });
    setCachedCastCurve(cacheKey, failure);
    return failure;
  }

  const targets: CastTarget[] = [];
  const seenTargets = new Set<string>();
  for (const name of request.cards) {
    const resolved = castTargets(view, profile, name);
    if (resolved.length === 0) {
      const failure = err({ kind: "CastCardNotInDeck" as const, name });
      setCachedCastCurve(cacheKey, failure);
      return failure;
    }
    for (const target of resolved) {
      if (seenTargets.has(target.name)) continue;
      seenTargets.add(target.name);
      targets.push(target);
    }
  }
  const rule = {
    policy: COMMANDER_KEEP,
    freeMulligan: formatRules(view.deck.format).freeFirstMulligan,
    maxMulligans: MAX_MULLIGANS,
  };
  const simulation = simulateCasting(cards, targets, {
    rng: seededRng(request.seed ?? `cast-${view.deck.id}`),
    runs: request.runs,
    onTheDraw: request.onTheDraw,
    lastTurn: request.lastTurn,
    rule,
  });
  const report = ok({
    runs: simulation.runs,
    marginPct: Math.round(simulation.marginOfError * 1000) / 10,
    onTheDraw: request.onTheDraw,
    cards: simulation.curves.map(describeCurve),
  });
  setCachedCastCurve(cacheKey, report);
  return report;
}

function describeCurve(curve: CastCurve): CastReport["cards"][number] {
  const words = curve.misses
    .filter((miss) => miss.share >= 0.01)
    .slice(0, 3)
    .map((miss) => {
      const reason =
        miss.reason in MISS_WORDS
          ? MISS_WORDS[miss.reason as keyof typeof MISS_WORDS]
          : `no ${miss.reason.split(":")[1]} source`;
      return `${reason} ${Math.round(miss.share * 100)}%`;
    });
  return {
    card: curve.name,
    byTurnPct: curve.byTurn.map((chance) => Math.round(chance * 100)),
    medianTurn: curve.medianTurn,
    misses: words.join(", "),
  };
}

/** The card(s) to cast (or all commanders, including partners), with cost reducers counted. */
function castTargets(view: CastDeckView, profile: DeckPlan | null, name: string): CastTarget[] {
  const wanted = name.trim().toLowerCase();
  const lines =
    wanted === COMMANDER_WORD
      ? view.lines.filter((candidate) => candidate.board === "commander")
      : view.lines
          .filter(
            (candidate) => isPlayed(candidate.board) && candidate.name.toLowerCase() === wanted,
          )
          .slice(0, 1);
  if (lines.length === 0) return [];
  const commanderNames = view.lines.filter((l) => l.board === "commander").map((l) => l.name);
  const commanderProfile = commanderOnlyProfile(profile ?? undefined, commanderNames);
  return lines.map((line) => {
    const manaValue = effectiveManaValue(
      line.manaValue ?? 0,
      {
        typeLine: line.typeLine,
        manaCost: line.manaCost,
        isBlitz: line.keywords.includes("Blitz"),
        isCommander: line.board === "commander",
      },
      commanderProfile,
      0,
    );
    return {
      name: line.name,
      typeLine: line.typeLine,
      manaValue,
      pips: parseCost(line.manaCost).pips,
      mustDraw: line.board !== "commander",
    };
  });
}
