// How a draft runs (design doc 17, section 3; design doc 77). Each way of playing limited is a row
// in this table (the Strategy pattern, as data), so the rest of the domain asks the style instead
// of assuming "three packs, left-right-left". Rochester or Winston drafts would be new rows.

export const DRAFT_STYLE_NAMES = ["booster", "sealed", "cube", "rochester", "winston"] as const;
export type DraftStyleName = (typeof DRAFT_STYLE_NAMES)[number];

export type PassDirection = "left" | "right";

export type DraftStyle = Readonly<{
  /** How players and notes name it: "Bloomburrow draft", "Bloomburrow sealed". */
  noun: string;
  /** How many packs each player opens: one per round when drafting. */
  packsPerPlayer: number;
  /** False for Sealed: every card goes straight to the pool of the player who opened it. */
  drafted: boolean;
  /** The fewest players it can start with. */
  minSeats: number;
  /** The most players it allows. */
  maxSeats: number;
  /** Which way packs travel in a round (rounds count from 1). */
  passDirection(round: number): PassDirection;
}>;

const boosterDraft: DraftStyle = {
  noun: "draft",
  packsPerPlayer: 3,
  drafted: true,
  minSeats: 2,
  maxSeats: 8,
  passDirection: (round) => (round % 2 === 0 ? "right" : "left"),
};

/** Six packs each, opened at once, no passing; one player can play it alone (design doc 77). */
const sealedPool: DraftStyle = {
  noun: "sealed",
  packsPerPlayer: 6,
  drafted: false,
  minSeats: 1,
  maxSeats: 8,
  passDirection: () => "left",
};

/**
 * A booster draft whose packs are dealt from one of the host's decks (design doc 77). A practice
 * draft: free, and the picks don't go into anyone's collection, since the cards are the host's.
 */
const cubeDraft: DraftStyle = {
  ...boosterDraft,
  noun: "cube draft",
};

/**
 * Rochester draft: one pack opened face-up in the center at a time; players pick one card in
 * snake order (0 -> n-1 -> n-1 -> 0) and every pick is public.
 */
const rochesterDraft: DraftStyle = {
  ...boosterDraft,
  noun: "Rochester draft",
};

/**
 * Winston draft: strictly 2 players pooling 6 packs (3 each) into one face-down stack and 3 piles,
 * taking or passing piles one by one.
 */
const winstonDraft: DraftStyle = {
  noun: "Winston draft",
  packsPerPlayer: 3,
  drafted: true,
  minSeats: 2,
  maxSeats: 2,
  passDirection: () => "left",
};

export const DRAFT_STYLES: Readonly<Record<DraftStyleName, DraftStyle>> = {
  booster: boosterDraft,
  sealed: sealedPool,
  cube: cubeDraft,
  rochester: rochesterDraft,
  winston: winstonDraft,
};

/**
 * The seat a pack goes to next. Seats sit in a circle numbered 0…n-1: passing left goes to the
 * next number, passing right to the previous one. With two players both are the same seat.
 */
export function passTarget(seat: number, direction: PassDirection, seatCount: number): number {
  const step = direction === "left" ? 1 : -1;
  // `%` in JavaScript keeps the sign of the left side (-1 % 4 is -1, not 3 as in Python),
  // so add seatCount before taking the remainder.
  return (seat + step + seatCount) % seatCount;
}

/**
 * Boosters made for drafting: Play Boosters (2024 on), Draft Boosters before them, and older
 * sets' only booster ("default"). Set, Collector and Jumpstart boosters aren't drafted.
 */
export const DRAFTABLE_BOOSTER_TYPES: readonly string[] = ["play", "draft", "default"];
