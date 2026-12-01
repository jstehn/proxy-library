// A card's 17Lands rating as a draft strength (design doc 77, section 4). GIH WR is compared with
// the rest of its set: a set's average card and a set's best cards differ from set to set, so the
// strength is how many standard deviations the card sits above or below its set's average.

/** Fewer games in hand than this and a win rate is mostly noise: the card counts as unrated. */
export const MIN_GAMES_IN_HAND = 500;

/** The average and spread of GIH WR over a set's cards with enough games. */
export type SetSpread = Readonly<{ mean: number; deviation: number }>;

export type CardRating = Readonly<{ gamesInHand: number; winRateInHand: number }>;

/** How far above (positive) or below its set's average a card's GIH WR is; null if unrated. */
export function limitedScore(rating: CardRating, spread: SetSpread | undefined): number | null {
  if (rating.gamesInHand < MIN_GAMES_IN_HAND) return null;
  if (spread === undefined || spread.deviation <= 0) return null;
  return (rating.winRateInHand - spread.mean) / spread.deviation;
}

/** Where a set's average card sits on the 0–4 strength scale: between an uncommon and a rare. */
const AVERAGE_STRENGTH = 1.8;
/** Strength per standard deviation: two above average (a bomb) is 3.4. */
const STRENGTH_PER_DEVIATION = 0.8;

export function strengthFromScore(score: number): number {
  return Math.min(4, Math.max(0, AVERAGE_STRENGTH + STRENGTH_PER_DEVIATION * score));
}
