import { describe, expect, it } from "vitest";
import { seededRng } from "@/shared/kernel";
import { computeGroupOdds } from "./group-odds";

describe("computeGroupOdds (#10)", () => {
  it("computes exact hypergeometric per-group lines and seeded Monte Carlo AND conditions", () => {
    const deck = [
      { name: "Goblin Welder", quantity: 1 },
      { name: "Scrap Welder", quantity: 1 },
      { name: "Daretti, Scrap Savant", quantity: 1 },
      { name: "Faithless Looting", quantity: 1 },
      { name: "Scrapwork Mutt", quantity: 1 },
      { name: "Mountain", quantity: 94 },
    ];

    const report = computeGroupOdds(
      deck,
      {
        groups: {
          "cheat engines": ["Goblin Welder", "Scrap Welder", "Daretti, Scrap Savant"],
          "discard outlets": ["Faithless Looting", "Scrapwork Mutt", "Daretti, Scrap Savant"],
        },
        conditions: [
          {
            label: "engine AND discard",
            groups: ["cheat engines", "discard outlets"],
            byTurn: 4,
          },
        ],
        lastTurn: 4,
        onTheDraw: false,
        trials: 2000,
      },
      seededRng("group-odds-test"),
    );

    expect(report.librarySize).toBe(99);
    expect(report.groups).toHaveLength(2);
    expect(report.groups[0].copiesInDeck).toBe(3);
    expect(report.groups[0].line).toMatch(/^cheat engines \(3\): T1:\d+ T2:\d+ T3:\d+ T4:\d+$/);
    // 3 copies in 99 cards, 7 cards seen on T1 -> 1 - C(96,7)/C(99,7) ≈ 20%
    expect(report.groups[0].byTurnPct[0]).toBe(20);
    expect(report.conditions).toHaveLength(1);
    expect(report.conditions[0].chancePct).toBeGreaterThan(5);
    expect(report.conditions[0].chancePct).toBeLessThan(40);
    expect(report.conditions[0].line).toContain("engine AND discard (by T4):");
  });
});
