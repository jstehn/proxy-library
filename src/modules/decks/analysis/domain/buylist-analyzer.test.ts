import { describe, expect, it } from "vitest";
import { createAnalyzerRegistry } from "./analyzer";
import { buylistAnalyzer, computeBuylistDelta } from "./buylist-analyzer";
import { makeJovenChandlerFixture } from "../testing/joven-chandler-fixture";

describe("buylistAnalyzer", () => {
  it("lists unowned cards sorted by cheapest price desc with integer cents and wishlist payload", () => {
    const fixture = makeJovenChandlerFixture();
    const registry = createAnalyzerRegistry([buylistAnalyzer]);
    const result = registry.runSelected(["buylist"], {
      overview: fixture.overview,
      profile: fixture.profile,
    });

    // Factual analyzer has no heuristic note
    expect(result.buylist.note).toBeUndefined();
    const data = result.buylist.data as ReturnType<typeof buylistAnalyzer.analyze>;
    expect(data.ownershipSource).toBe("game_and_real");
    expect(data.items[0]?.name).toBe("Portal to Phyrexia");
    expect(data.items[0]?.cheapestPriceCents).toBe(2800);
    expect(data.totalCostCents).toBeGreaterThan(0);
    expect(data.wishlistPayload.action).toBe("add");
    expect(data.wishlistPayload.wishes[0]?.card).toBe("Portal to Phyrexia");
  });

  it("computes compact buylist delta and flags added cards over maxCardPriceCents", () => {
    const fixture = makeJovenChandlerFixture();
    const withoutPortal = fixture.view.lines.filter((line) => line.name !== "Portal to Phyrexia");
    const delta = computeBuylistDelta(
      withoutPortal,
      fixture.view.lines,
      [
        {
          oracleId: "oracle-portal-to-phyrexia",
          name: "Portal to Phyrexia",
          beforeQuantity: 0,
          afterQuantity: 1,
        },
      ],
      true,
      2000, // $20/card cap
    );

    expect(delta.cardsDelta).toBe(1);
    expect(delta.costDeltaCents).toBe(2800);
    expect(delta.summary).toContain("+1 cards, +$28.00");
    expect(delta.overPriceCap).toEqual([
      { card: "Portal to Phyrexia", priceCents: 2800, capCents: 2000 },
    ]);
  });
});
