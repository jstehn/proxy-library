import { err, ok, shuffled, type Result, type Rng } from "@/shared/kernel";
import type { CardRef } from "./abilities";
import {
  buildOpenedPacks,
  draftedBy,
  refOf,
  refreshDeadlines,
  seatsInOrder,
  withCard,
  type Draft,
  type HandedOutBasic,
  type OpenedPack,
  type WinstonState,
} from "./draft";
import type { AbilityUnavailable, DraftNotRunning, NotYourTurn } from "./errors";
import { DRAFT_STYLES } from "./style";

export type { WinstonState } from "./draft";

// Winston draft state machine (2 players, 6 packs pooled into one face-down stack + 3 piles).
// Each turn the active player looks at Pile 1 -> Pile 2 -> Pile 3:
// - Taking a pile drafts all its cards and replaces that pile with 1 card from the stack.
// - Passing a pile adds 1 card from the stack to it and moves to the next non-empty pile.
// - Passing the last available pile drafts the top card of the stack blind.
// The draft finishes when the stack and all three piles are empty.

const PILE_INDICES = [0, 1, 2] as const;
type PileIndex = (typeof PILE_INDICES)[number];

function firstNonEmptyPile(
  piles: readonly [readonly CardRef[], readonly CardRef[], readonly CardRef[]],
  afterIndex = -1,
): PileIndex | null {
  for (const index of PILE_INDICES) {
    if (index > afterIndex && piles[index].length > 0) return index;
  }
  return null;
}

function isWinstonEmpty(state: WinstonState): boolean {
  return state.stack.length === 0 && state.piles.every((pile) => pile.length === 0);
}

/** Whether the active player is allowed to pass the pile they are currently viewing. */
export function canPassWinstonPile(state: WinstonState): boolean {
  return state.stack.length > 0 || firstNonEmptyPile(state.piles, state.currentPileIndex) !== null;
}

/**
 * Starts a 2-player Winston draft: pools all 6 opened packs into one shuffled face-down stack,
 * deals 1 card to each of the 3 piles, and gives seat 0 the first turn on Pile 1.
 */
export function startWinston(
  draft: Draft,
  opened: ReadonlyArray<ReadonlyArray<OpenedPack>>,
  now: Date,
  rng: Rng,
  handedOut: readonly HandedOutBasic[] = [],
): Draft {
  const style = DRAFT_STYLES.winston;
  const seats = seatsInOrder(draft).map((seat, index) => ({ ...seat, seatNumber: index }));
  if (
    seats.length !== style.minSeats ||
    opened.length !== seats.length ||
    opened.some((row) => row.length !== style.packsPerPlayer)
  ) {
    throw new RangeError("startWinston needs 2 seats with 3 opened packs each");
  }

  const packs = buildOpenedPacks(seats, opened, style.packsPerPlayer);

  const allRefs = packs.flatMap((pack) => pack.cards.map((card) => refOf(pack, card)));
  const deck = shuffled(rng, allRefs);
  const pileZero = deck.slice(0, 1);
  const pileOne = deck.slice(1, 2);
  const pileTwo = deck.slice(2, 3);
  const stack = deck.slice(3);
  const piles: readonly [readonly CardRef[], readonly CardRef[], readonly CardRef[]] = [
    pileZero,
    pileOne,
    pileTwo,
  ];
  const initialIndex = firstNonEmptyPile(piles) ?? 0;
  const winstonState: WinstonState = {
    stack,
    piles,
    activeSeat: 0,
    currentPileIndex: initialIndex,
  };
  const finished = isWinstonEmpty(winstonState);
  const started: Draft = {
    ...draft,
    status: finished ? "finished" : "drafting",
    round: 1,
    seats,
    packs,
    basicsHandedOut: handedOut,
    winstonState,
    startedAt: now,
    finishedAt: finished ? now : null,
    version: draft.version + 1,
  };
  return refreshDeadlines(started, now);
}

function recordWinstonPicks(
  draft: Draft,
  seatNumber: number,
  refs: readonly CardRef[],
  now: Date,
  options: Readonly<{ auto: boolean; random: boolean }>,
): Draft {
  let pickNumber = draftedBy(draft, seatNumber).length;
  let next = draft;
  for (const ref of refs) {
    pickNumber += 1;
    const currentPickNumber = pickNumber;
    next = withCard(next, ref, (card) => ({
      ...card,
      pick: {
        seat: seatNumber,
        pickNumber: currentPickNumber,
        auto: options.auto,
        at: now,
        round: 1,
        random: options.random,
        state: "faceDown",
        poolSeat: seatNumber,
        notes: [],
      },
    }));
  }
  return next;
}

function replacePile(
  piles: readonly [readonly CardRef[], readonly CardRef[], readonly CardRef[]],
  index: PileIndex,
  replacement: readonly CardRef[],
): readonly [readonly CardRef[], readonly CardRef[], readonly CardRef[]] {
  return [
    index === 0 ? replacement : piles[0],
    index === 1 ? replacement : piles[1],
    index === 2 ? replacement : piles[2],
  ];
}

export type WinstonActionError = DraftNotRunning | NotYourTurn | AbilityUnavailable;

/** Active seat takes every card in the pile they are viewing, replenishing it from the stack. */
export function takePile(
  draft: Draft,
  seatNumber: number,
  now: Date,
  auto = false,
): Result<Draft, WinstonActionError> {
  if (draft.status !== "drafting" || draft.style !== "winston" || draft.winstonState === null) {
    return err({ kind: "DraftNotRunning" });
  }
  const state = draft.winstonState;
  if (state.activeSeat !== seatNumber) return err({ kind: "NotYourTurn" });

  const pile = state.piles[state.currentPileIndex];
  if (pile.length === 0) {
    return err({ kind: "AbilityUnavailable", reason: "that pile is empty" });
  }

  let next = recordWinstonPicks(draft, seatNumber, pile, now, { auto, random: false });
  const [replacement, ...restStack] = state.stack;
  const nextPiles = replacePile(
    state.piles,
    state.currentPileIndex,
    replacement === undefined ? [] : [replacement],
  );
  const nextSeat = (seatNumber + 1) % draft.seats.length;
  const nextState: WinstonState = {
    stack: restStack,
    piles: nextPiles,
    activeSeat: nextSeat,
    currentPileIndex: firstNonEmptyPile(nextPiles) ?? 0,
  };
  const finished = isWinstonEmpty(nextState);
  next = {
    ...next,
    status: finished ? "finished" : "drafting",
    finishedAt: finished ? now : null,
    winstonState: nextState,
    version: draft.version + 1,
  };
  return ok(refreshDeadlines(next, now));
}

/**
 * Active seat passes the current pile: 1 card from the stack is added to it, and the seat looks at
 * the next non-empty pile. After passing the last available pile, they take the top card of the
 * stack blind and the turn passes to the other seat.
 */
export function passPile(
  draft: Draft,
  seatNumber: number,
  now: Date,
  auto = false,
): Result<Draft, WinstonActionError> {
  if (draft.status !== "drafting" || draft.style !== "winston" || draft.winstonState === null) {
    return err({ kind: "DraftNotRunning" });
  }
  const state = draft.winstonState;
  if (state.activeSeat !== seatNumber) return err({ kind: "NotYourTurn" });
  if (!canPassWinstonPile(state)) {
    return err({
      kind: "AbilityUnavailable",
      reason: "the stack is empty, so you must take this pile",
    });
  }

  let next = draft;
  let stack = state.stack;
  let piles = state.piles;

  // Passing adds 1 face-down card from the stack to the passed pile (if the stack isn't empty).
  if (stack.length > 0) {
    const [added, ...remaining] = stack;
    stack = remaining;
    piles = replacePile(piles, state.currentPileIndex, [...piles[state.currentPileIndex], added]);
  }

  const nextPileIndex = firstNonEmptyPile(piles, state.currentPileIndex);
  if (nextPileIndex !== null) {
    const nextState: WinstonState = {
      stack,
      piles,
      activeSeat: seatNumber,
      currentPileIndex: nextPileIndex,
    };
    return ok(
      refreshDeadlines({ ...next, winstonState: nextState, version: draft.version + 1 }, now),
    );
  }

  // Passed the last pile: take the top card of the stack blind (if any) and pass the turn.
  if (stack.length > 0) {
    const [blindCard, ...remaining] = stack;
    stack = remaining;
    next = recordWinstonPicks(next, seatNumber, [blindCard], now, { auto, random: true });
  }

  const nextSeat = (seatNumber + 1) % draft.seats.length;
  const nextState: WinstonState = {
    stack,
    piles,
    activeSeat: nextSeat,
    currentPileIndex: firstNonEmptyPile(piles) ?? 0,
  };
  const finished = isWinstonEmpty(nextState);
  return ok(
    refreshDeadlines(
      {
        ...next,
        status: finished ? "finished" : "drafting",
        finishedAt: finished ? now : null,
        winstonState: nextState,
        version: draft.version + 1,
      },
      now,
    ),
  );
}
