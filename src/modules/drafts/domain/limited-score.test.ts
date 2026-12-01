import { describe, expect, it } from "vitest";
import { limitedScore, MIN_GAMES_IN_HAND, strengthFromScore } from "./limited-score";

const spread = { mean: 0.55, deviation: 0.025 };

describe("limitedScore", () => {
  it("is how many standard deviations a card's GIH WR sits from its set's average", () => {
    expect(limitedScore({ gamesInHand: 5000, winRateInHand: 0.6 }, spread)).toBeCloseTo(2, 5);
    expect(limitedScore({ gamesInHand: 5000, winRateInHand: 0.525 }, spread)).toBeCloseTo(-1, 5);
  });

  it("leaves a card unrated with too few games, or without a set spread", () => {
    const fewGames = { gamesInHand: MIN_GAMES_IN_HAND - 1, winRateInHand: 0.7 };
    expect(limitedScore(fewGames, spread)).toBeNull();
    expect(limitedScore({ gamesInHand: 5000, winRateInHand: 0.6 }, undefined)).toBeNull();
    expect(
      limitedScore({ gamesInHand: 5000, winRateInHand: 0.6 }, { mean: 0.5, deviation: 0 }),
    ).toBeNull();
  });
});

describe("strengthFromScore", () => {
  it("puts the average card at 1.8 and keeps strength within 0–4", () => {
    expect(strengthFromScore(0)).toBe(1.8);
    expect(strengthFromScore(10)).toBe(4);
    expect(strengthFromScore(-10)).toBe(0);
  });
});
