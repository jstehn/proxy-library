import { describe, expect, it } from "vitest";
import { makeJovenChandlerFixture } from "./joven-chandler-fixture";

describe("makeJovenChandlerFixture", () => {
  it("builds a 100-card Commander fixture deck with faked salt and buylist cards", () => {
    const fixture = makeJovenChandlerFixture();
    const playedTotal = fixture.view.lines
      .filter((line) => line.board === "main" || line.board === "commander")
      .reduce((sum, line) => sum + line.quantity, 0);

    expect(playedTotal).toBe(100);
    expect(fixture.view.lines.filter((line) => line.board === "commander")).toHaveLength(1);
    expect(fixture.saltByOracleId.get("oracle-blood-moon")?.salt).toBe(2.38);
    expect(fixture.saltTop100.threshold).toBe(1.92);
    expect(fixture.view.lines.some((line) => line.owned === 0)).toBe(true);
  });
});
