import { describe, expect, it } from "vitest";
import { checkDeckFreshness } from "./freshness";
import { makeJovenChandlerFixture } from "../testing/joven-chandler-fixture";

describe("checkDeckFreshness (#9)", () => {
  it("returns null when primer, profile, and note tags match the current deck", () => {
    const fixture = makeJovenChandlerFixture();
    const report = checkDeckFreshness(
      fixture.view,
      fixture.profile,
      fixture.overview.profile?.primer ?? null,
    );
    expect(report).toBeNull();
  });

  it("reports stale primer cards, stale profile cards, and heading-vs-tag conflicts, with opt-in patches", () => {
    const fixture = makeJovenChandlerFixture();
    const linesWithConflict = fixture.view.lines.map((line) =>
      line.name === "Sol Ring" ? { ...line, heading: "Removal", tags: ["Ramp"] } : line,
    );
    const viewWithConflict = { ...fixture.view, lines: linesWithConflict };
    const primer =
      "## Game Plan\nUse [[Goblin Welder]] and [[Dockside Extortionist]] to win.\n## Synergy\nPair [[Krark-Clan Ironworks]] with [[Spine of Ish Sah]].";
    const profileWithStale = {
      ...fixture.profile,
      keyCards: [
        ...fixture.profile.keyCards,
        { cardName: "Dockside Extortionist", reason: "Cut earlier" },
      ],
    };

    const compact = checkDeckFreshness(viewWithConflict, profileWithStale, primer);
    expect(compact).not.toBeNull();
    expect(compact?.stalePrimer).toEqual([
      { section: "Game Plan", cards: ["Dockside Extortionist"] },
      { section: "Synergy", cards: ["Krark-Clan Ironworks"] },
    ]);
    expect(compact?.staleProfileCards).toEqual(["Dockside Extortionist"]);
    expect(compact?.conflictingNoteTags).toEqual([
      { card: "Sol Ring", heading: "Removal", conflictingTags: ["Ramp"] },
    ]);

    const withPatches = checkDeckFreshness(viewWithConflict, profileWithStale, primer, {
      includePatches: true,
    });
    expect(withPatches?.stalePrimer[0]?.suggestedPatch).toContain(
      "~~Dockside Extortionist~~ (cut)",
    );
  });
});
