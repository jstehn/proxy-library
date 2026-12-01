// How alike two texts are, in words instead of a percentage (design doc 76, step 3). The scorer
// still sorts by the exact cosine similarity; only what a player reads is a band.

/** "close" reads as "much like" / "nearly the same", "some" as "a bit like" / "similar". */
export type Closeness = "close" | "some";

/** A card's text similarity to the rest of the deck counts as close from here. */
export const CLOSE_TO_DECK = 0.7;

/** A cut and its replacement do nearly the same thing from here. */
export const CLOSE_EFFECT = 0.8;

/** The band a similarity in [0, 1] falls in, given where "close" starts. */
export function closeness(similarity: number, closeFrom: number): Closeness {
  return similarity >= closeFrom ? "close" : "some";
}
