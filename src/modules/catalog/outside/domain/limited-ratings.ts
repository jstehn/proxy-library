// 17Lands game data, totalled per card (design doc 77, ADR 0032). The public dump has one row per
// Arena game and, for every card of the set, columns counting copies in the opening hand
// (`opening_hand_<name>`) and drawn later (`drawn_<name>`), plus whether the game was `won`. A card
// was "in hand" in a game when either count is above zero; its GIH WR is the share of those games
// that were won. Pure: the gateway feeds it lines, one at a time.

/** One card's totals over every game of a set. */
export type CardGameTotals = Readonly<{
  /** The card's name as 17Lands writes it (the front face of a double-faced card). */
  name: string;
  gamesInHand: number;
  winsInHand: number;
}>;

/** Where each card's columns sit in a row, read once from the header. */
export type GameDataColumns = Readonly<{
  won: number;
  cards: ReadonlyArray<Readonly<{ name: string; openingHand: number; drawn: number }>>;
}>;

const OPENING_HAND = "opening_hand_";
const DRAWN = "drawn_";

/** Finds the columns we need, or explains which are missing (17Lands promises no stable format). */
export function gameDataColumns(header: readonly string[]): GameDataColumns | string {
  const won = header.indexOf("won");
  if (won === -1) return "no `won` column";
  const drawnAt = new Map<string, number>();
  header.forEach((column, index) => {
    if (column.startsWith(DRAWN)) drawnAt.set(column.slice(DRAWN.length), index);
  });
  const cards: Array<{ name: string; openingHand: number; drawn: number }> = [];
  header.forEach((column, index) => {
    if (!column.startsWith(OPENING_HAND)) return;
    const name = column.slice(OPENING_HAND.length);
    const drawn = drawnAt.get(name);
    if (drawn !== undefined) cards.push({ name, openingHand: index, drawn });
  });
  if (cards.length === 0) return "no `opening_hand_` / `drawn_` card columns";
  return { won, cards };
}

/** Running totals: games in hand and wins in hand, per card column. */
export type GameTally = Readonly<{
  columns: GameDataColumns;
  gamesInHand: number[];
  winsInHand: number[];
}>;

export function newTally(columns: GameDataColumns): GameTally {
  return {
    columns,
    gamesInHand: columns.cards.map(() => 0),
    winsInHand: columns.cards.map(() => 0),
  };
}

const isWin = (value: string | undefined) => value === "True" || value === "true" || value === "1";

/**
 * Adds one game (a row's fields) to the tally. Mutates the tally's counters: a dump has hundreds of
 * thousands of games, and copying two arrays per game would be wasted work.
 */
export function tallyGame(tally: GameTally, fields: readonly string[]): void {
  const won = isWin(fields[tally.columns.won]);
  tally.columns.cards.forEach((card, index) => {
    const inHand = Number(fields[card.openingHand]) > 0 || Number(fields[card.drawn]) > 0;
    if (!inHand) return;
    tally.gamesInHand[index] += 1;
    if (won) tally.winsInHand[index] += 1;
  });
}

/** The tally as one row per card that was ever in hand. */
export function cardTotals(tally: GameTally): CardGameTotals[] {
  return tally.columns.cards
    .map((card, index) => ({
      name: card.name,
      gamesInHand: tally.gamesInHand[index],
      winsInHand: tally.winsInHand[index],
    }))
    .filter((card) => card.gamesInHand > 0);
}
