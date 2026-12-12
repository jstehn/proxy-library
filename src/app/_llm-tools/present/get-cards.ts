import type { CardLookup } from "@/modules/catalog";
import { money, priceCents } from "../tool";
import { dedupeCardText, makeKnownCardSet, projectFields } from "../token-budget";
import { compactMoneyFields } from "./money";

// What get_cards says (detail "full" and "compact"): the capability's answer reshaped for the
// model. Money is plain cents; a price point keeps its day beside `cents` and `text`.

type Found = Extract<CardLookup, { found: true }>;

type CardPresentOptions = Readonly<{
  includePrice?: boolean;
  includeSets?: boolean;
  fields?: readonly string[];
  knownCards?: readonly string[];
  saltByOracleId?: ReadonlyMap<string, number | null>;
}>;

function fullCard(card: CardLookup, options: CardPresentOptions = {}): Record<string, unknown> {
  if (!card.found) return { query: card.query, found: false };
  const knownCards = makeKnownCardSet(options.knownCards);
  const point = (at: { day: string; price: number } | null) =>
    at === null ? null : { day: at.day, ...money(at.price) };
  const raw: Record<string, unknown> = {
    query: card.query,
    found: true,
    name: card.card.name,
    oracleId: card.card.oracleId,
    printingId: card.card.printingId,
    typeLine: card.card.typeLine,
    manaCost: card.card.manaCost,
    colorIdentity: card.card.colorIdentity,
    faces: knownCards.has(card.card.name.trim().toLowerCase()) ? "(text unchanged)" : card.faces,
    set: card.set,
    ...(options.saltByOracleId?.has(card.card.oracleId)
      ? { salt: options.saltByOracleId.get(card.card.oracleId) ?? null }
      : {}),
    priceTrend: card.priceTrend.map((trend) => ({
      finish: trend.finish,
      first: point(trend.first),
      latest: point(trend.latest),
      low: trend.low === null ? null : money(trend.low),
      high: trend.high === null ? null : money(trend.high),
    })),
    owned: card.owned,
    ownedGame: card.owned.game,
    ownedReal: card.owned.real,
    ownedOfThisPrinting: card.ownedOfThisPrinting,
    decksUsing: card.decksUsing,
    wishes: card.wishes.map((wish) => ({ wishId: wish.id, quantity: wish.quantity })),
    printingsForSale: card.printingsForSale.map((printing) => ({
      printingId: printing.printingId,
      set: printing.set,
      number: printing.number,
      variant: printing.variant,
      prices: Object.fromEntries(
        Object.entries(printing.prices).map(([finish, cents]) => [finish, money(cents)]),
      ),
    })),
  };
  return options.fields && options.fields.length > 0 ? projectFields(raw, options.fields) : raw;
}

type CompactCardOptions = Readonly<{
  includePrice: boolean;
  includeSets: boolean;
  fields?: readonly string[];
  knownCards?: readonly string[];
  saltByOracleId?: ReadonlyMap<string, number | null>;
}>;

function compactCard(card: Found, options: CompactCardOptions) {
  const knownCards = makeKnownCardSet(options.knownCards);
  const fullText = card.faces
    .map((face) => (face as { text?: string }).text ?? "")
    .filter(Boolean)
    .join("\n---\n");
  const text = dedupeCardText(card.card.name, fullText, knownCards) ?? "";
  const cents = card.printingsForSale.flatMap((printing) => Object.values(printing.prices));
  const sets = options.includeSets
    ? (card.sets ?? [...new Set(card.printingsForSale.map((printing) => printing.set))].sort())
    : undefined;
  const raw: Record<string, unknown> = {
    name: card.card.name,
    manaCost: card.card.manaCost,
    typeLine: card.card.typeLine,
    colorIdentity: card.card.colorIdentity,
    text,
    ownedGame: card.owned.game,
    ownedReal: card.owned.real,
    ...(options.saltByOracleId?.has(card.card.oracleId)
      ? { salt: options.saltByOracleId.get(card.card.oracleId) ?? null }
      : {}),
    ...(options.includePrice
      ? { cheapestPriceCents: cents.length > 0 ? Math.min(...cents) : null }
      : {}),
    ...(sets !== undefined ? { sets } : {}),
    decksUsing: card.decksUsing,
    wishes: card.wishes.map((wish) => ({ wishId: wish.id, quantity: wish.quantity })),
  };
  return options.fields && options.fields.length > 0 ? projectFields(raw, options.fields) : raw;
}

/** get_cards with detail "full": every field of every card. */
export function presentFullCards(
  cards: readonly CardLookup[],
  options: CardPresentOptions = {},
): unknown {
  return compactMoneyFields({ cards: cards.map((card) => fullCard(card, options)) });
}

/** get_cards with detail "compact" (the default): the short card, with price/sets only on request. */
export function presentCompactCards(
  cards: readonly CardLookup[],
  options: CompactCardOptions,
): unknown {
  return {
    cards: cards.map((card) =>
      card.found ? compactCard(card, options) : compactMoneyFields(fullCard(card, options)),
    ),
  };
}

/** get_cards with detail "owned": the quick batch check. */
export function presentOwnedCards(
  checked: ReadonlyArray<Record<string, unknown> & { inCatalog: boolean }>,
  includePrice: boolean,
  fields?: readonly string[],
): unknown {
  return {
    cards: checked.map((entry) => {
      if (!entry.inCatalog) return entry;
      const decks = Array.isArray(entry.decks) ? entry.decks : [];
      const raw: Record<string, unknown> = {
        name: entry.name,
        inCatalog: true,
        ownedGame: entry.ownedGame,
        ownedReal: entry.ownedReal,
        ...(includePrice
          ? { priceCents: priceCents(entry.cheapestPriceCents as number | null) }
          : {}),
        ...(decks.length > 0 ? { decks } : {}),
      };
      return fields && fields.length > 0 ? projectFields(raw, fields) : raw;
    }),
  };
}
