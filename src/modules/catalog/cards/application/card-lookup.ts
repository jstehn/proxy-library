import type { Actor } from "@/modules/accounts";
import { ok, type Result } from "@/shared/kernel";
import { type Finish, type CardFacts, type CardIdentity } from "@/shared/mtg";

// Looking cards up by name or id for a player: the card itself, its price trend and store
// printings, and what the player has of it (audit S1: the get_cards tool and any page that
// answers the same question). What belongs to other modules (copies, decks, wishes) comes
// through ports wired in src/server/composition/capabilities.ts.

export type FoundCard = CardIdentity &
  Pick<CardFacts, "name" | "typeLine" | "manaCost"> &
  Readonly<{
    colorIdentity: readonly string[];
  }>;

export type CopyOfPrinting = Readonly<{
  printingId: string;
  setCode: string;
  collectorNumber: string;
  finish: Finish;
  quantity: number;
}>;

export type PricePointOf = Readonly<{ day: string; price: number }>;

export type StorePrintingOf = Readonly<{
  printingId: string;
  set: string;
  number: string;
  variant: string;
  prices: Readonly<Record<string, number>>;
}>;

type CardDetail = Readonly<{
  card: { faces: readonly unknown[] };
  setCode: string;
  setName: string;
}>;

type DeckUsage = Readonly<{ id: number; name: string; quantity: number }>;
type WishSummary = Readonly<{ id: unknown; quantity: number }>;

export type CardLookupReaders = Readonly<{
  find(query: string): Promise<FoundCard | null>;
  findMany?(queries: readonly string[]): Promise<Map<string, FoundCard>>;
  detail(printingId: string): Promise<CardDetail | null>;
  detailsMany?(printingIds: readonly string[]): Promise<ReadonlyMap<string, CardDetail>>;
  history(printingId: string): Promise<Partial<Record<string, readonly PricePointOf[]>>>;
  historyMany?(
    printingIds: readonly string[],
  ): Promise<ReadonlyMap<string, Partial<Record<string, readonly PricePointOf[]>>>>;
  ownedOfPrinting(actor: Actor, printingId: string): Promise<Partial<Record<Finish, number>>>;
  ownedOfPrintingsMany?(
    actor: Actor,
    printingIds: readonly string[],
  ): Promise<ReadonlyMap<string, Partial<Record<Finish, number>>>>;
  gameCopies(actor: Actor, oracleId: string): Promise<readonly CopyOfPrinting[]>;
  gameCopiesMany?(
    actor: Actor,
    oracleIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly CopyOfPrinting[]>>;
  realCopies(actor: Actor, oracleId: string): Promise<readonly CopyOfPrinting[]>;
  realCopiesMany?(
    actor: Actor,
    oracleIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly CopyOfPrinting[]>>;
  decksUsing(actor: Actor, printingId: string): Promise<readonly DeckUsage[]>;
  decksUsingMany?(
    actor: Actor,
    printingIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly DeckUsage[]>>;
  wishes(actor: Actor, printingId: string): Promise<readonly WishSummary[]>;
  wishesMany?(
    actor: Actor,
    oracleIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly WishSummary[]>>;
  storePrintings(actor: Actor, name: string): Promise<readonly StorePrintingOf[]>;
  storePrintingsMany?(
    oracleIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly StorePrintingOf[]>>;
  sets?(oracleId: string): Promise<readonly string[]>;
  setsMany?(oracleIds: readonly string[]): Promise<ReadonlyMap<string, readonly string[]>>;
}>;

export type CardLookup =
  | Readonly<{ query: string; found: false }>
  | Readonly<{
      query: string;
      found: true;
      card: FoundCard;
      faces: readonly unknown[];
      set: Readonly<{ code: string; name: string }> | null;
      priceTrend: ReadonlyArray<
        Readonly<{
          finish: string;
          first: { day: string; price: number } | null;
          latest: { day: string; price: number } | null;
          low: number | null;
          high: number | null;
        }>
      >;
      owned: Readonly<{
        total: number;
        game: number;
        real: number;
        printings: ReadonlyArray<CopyOfPrinting & Readonly<{ source: "game" | "real" }>>;
      }>;
      ownedOfThisPrinting: Partial<Record<Finish, number>>;
      decksUsing: readonly { id: number; name: string; quantity: number }[];
      wishes: readonly { id: unknown; quantity: number }[];
      printingsForSale: readonly StorePrintingOf[];
      sets?: readonly string[];
    }>;

type LookUpFlags = Readonly<{
  includeSets: boolean;
  includeHistory: boolean;
  includeStorePrintings: boolean;
  includeOwnedOfPrinting: boolean;
}>;

type PreloadedBatch = Readonly<{
  details: ReadonlyMap<string, CardDetail> | null;
  histories: ReadonlyMap<string, Partial<Record<string, readonly PricePointOf[]>>> | null;
  ownedOfPrintings: ReadonlyMap<string, Partial<Record<Finish, number>>> | null;
  gameCopies: ReadonlyMap<string, readonly CopyOfPrinting[]> | null;
  realCopies: ReadonlyMap<string, readonly CopyOfPrinting[]> | null;
  decksUsing: ReadonlyMap<string, readonly DeckUsage[]> | null;
  wishes: ReadonlyMap<string, readonly WishSummary[]> | null;
  storePrintings: ReadonlyMap<string, readonly StorePrintingOf[]> | null;
  sets: ReadonlyMap<string, readonly string[]> | null;
}>;

export function makeCardLookup(readers: CardLookupReaders) {
  async function lookUpOne(
    actor: Actor,
    query: string,
    card: FoundCard | null,
    preloaded: PreloadedBatch,
    flags: LookUpFlags,
  ): Promise<CardLookup> {
    if (card === null) return { query, found: false };
    const [
      detail,
      history,
      ownedOfThisPrinting,
      game,
      real,
      decksUsing,
      wishes,
      printingsForSale,
      sets,
    ] = await Promise.all([
      preloaded.details !== null
        ? Promise.resolve(preloaded.details.get(card.printingId) ?? null)
        : readers.detail(card.printingId),
      flags.includeHistory
        ? preloaded.histories !== null
          ? Promise.resolve(preloaded.histories.get(card.printingId) ?? {})
          : readers.history(card.printingId)
        : Promise.resolve<Partial<Record<string, readonly PricePointOf[]>>>({}),
      flags.includeOwnedOfPrinting
        ? preloaded.ownedOfPrintings !== null
          ? Promise.resolve(preloaded.ownedOfPrintings.get(card.printingId) ?? {})
          : readers.ownedOfPrinting(actor, card.printingId)
        : Promise.resolve<Partial<Record<Finish, number>>>({}),
      preloaded.gameCopies !== null
        ? Promise.resolve(preloaded.gameCopies.get(card.oracleId) ?? [])
        : readers.gameCopies(actor, card.oracleId),
      preloaded.realCopies !== null
        ? Promise.resolve(preloaded.realCopies.get(card.oracleId) ?? [])
        : readers.realCopies(actor, card.oracleId),
      preloaded.decksUsing !== null
        ? Promise.resolve(preloaded.decksUsing.get(card.printingId) ?? [])
        : readers.decksUsing(actor, card.printingId),
      preloaded.wishes !== null
        ? Promise.resolve(preloaded.wishes.get(card.oracleId) ?? [])
        : readers.wishes(actor, card.printingId),
      flags.includeStorePrintings
        ? preloaded.storePrintings !== null
          ? Promise.resolve(preloaded.storePrintings.get(card.oracleId) ?? [])
          : readers.storePrintings(actor, card.name)
        : Promise.resolve<readonly StorePrintingOf[]>([]),
      flags.includeSets
        ? preloaded.sets !== null
          ? Promise.resolve(preloaded.sets.get(card.oracleId) ?? [])
          : readers.sets
            ? readers.sets(card.oracleId)
            : Promise.resolve(undefined)
        : Promise.resolve(undefined),
    ]);
    const sum = (copies: readonly CopyOfPrinting[]) =>
      copies.reduce((total, copy) => total + copy.quantity, 0);
    const resolvedSets = flags.includeSets
      ? (sets ?? [...new Set(printingsForSale.map((printing) => printing.set))].sort())
      : undefined;
    return {
      query,
      found: true,
      card,
      faces: detail?.card.faces ?? [],
      set: detail === null ? null : { code: detail.setCode, name: detail.setName },
      priceTrend: Object.entries(history).map(([finish, points = []]) => {
        const prices = points.map((point) => point.price);
        const first = points[0];
        const latest = points[points.length - 1];
        return {
          finish,
          first: first === undefined ? null : { day: first.day, price: first.price },
          latest: latest === undefined ? null : { day: latest.day, price: latest.price },
          low: prices.length === 0 ? null : Math.min(...prices),
          high: prices.length === 0 ? null : Math.max(...prices),
        };
      }),
      owned: {
        total: sum(game) + sum(real),
        game: sum(game),
        real: sum(real),
        printings: [
          ...game.map((copy) => ({ ...copy, source: "game" as const })),
          ...real.map((copy) => ({ ...copy, source: "real" as const })),
        ],
      },
      ownedOfThisPrinting,
      decksUsing,
      wishes,
      printingsForSale,
      ...(resolvedSets !== undefined ? { sets: resolvedSets } : {}),
    };
  }

  async function lookUpCards(
    actor: Actor,
    request: Readonly<{
      queries: readonly string[];
      includeSets?: boolean;
      includeHistory?: boolean;
      includeStorePrintings?: boolean;
      includeOwnedOfPrinting?: boolean;
    }>,
  ): Promise<Result<CardLookup[], never>> {
    const flags: LookUpFlags = {
      includeSets: request.includeSets ?? false,
      includeHistory: request.includeHistory ?? true,
      includeStorePrintings: request.includeStorePrintings ?? true,
      includeOwnedOfPrinting: request.includeOwnedOfPrinting ?? true,
    };
    const foundByQuery = readers.findMany
      ? await readers.findMany(request.queries)
      : new Map(
          (
            await Promise.all(
              request.queries.map(async (query) => [query, await readers.find(query)] as const),
            )
          ).filter((entry): entry is readonly [string, FoundCard] => entry[1] !== null),
        );
    const foundCards = request.queries
      .map((query) => foundByQuery.get(query))
      .filter((card): card is FoundCard => card !== undefined);
    const foundPrintingIds = [...new Set(foundCards.map((card) => card.printingId))];
    const foundOracleIds = [...new Set(foundCards.map((card) => card.oracleId))];

    const [
      details,
      histories,
      ownedOfPrintings,
      gameCopies,
      realCopies,
      decksUsing,
      wishes,
      storePrintings,
      sets,
    ] =
      foundCards.length === 0
        ? [null, null, null, null, null, null, null, null, null]
        : await Promise.all([
            readers.detailsMany ? readers.detailsMany(foundPrintingIds) : Promise.resolve(null),
            flags.includeHistory && readers.historyMany
              ? readers.historyMany(foundPrintingIds)
              : Promise.resolve(null),
            flags.includeOwnedOfPrinting && readers.ownedOfPrintingsMany
              ? readers.ownedOfPrintingsMany(actor, foundPrintingIds)
              : Promise.resolve(null),
            readers.gameCopiesMany
              ? readers.gameCopiesMany(actor, foundOracleIds)
              : Promise.resolve(null),
            readers.realCopiesMany
              ? readers.realCopiesMany(actor, foundOracleIds)
              : Promise.resolve(null),
            readers.decksUsingMany
              ? readers.decksUsingMany(actor, foundPrintingIds)
              : Promise.resolve(null),
            readers.wishesMany ? readers.wishesMany(actor, foundOracleIds) : Promise.resolve(null),
            flags.includeStorePrintings && readers.storePrintingsMany
              ? readers.storePrintingsMany(foundOracleIds)
              : Promise.resolve(null),
            flags.includeSets && readers.setsMany
              ? readers.setsMany(foundOracleIds)
              : Promise.resolve(null),
          ]);
    const preloaded: PreloadedBatch = {
      details,
      histories,
      ownedOfPrintings,
      gameCopies,
      realCopies,
      decksUsing,
      wishes,
      storePrintings,
      sets,
    };
    return ok(
      await Promise.all(
        request.queries.map((query) =>
          lookUpOne(actor, query, foundByQuery.get(query) ?? null, preloaded, flags),
        ),
      ),
    );
  }
  return lookUpCards;
}
