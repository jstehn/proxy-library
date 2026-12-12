import { describe, expect, it } from "vitest";
import {
  attachSizeReport,
  dedupeCardText,
  estimateTokens,
  makeKnownCardSet,
  projectFields,
  TEXT_UNCHANGED_MARKER,
} from "./token-budget";

describe("token-budget helpers", () => {
  it("measures bytes and approxTokens and only attaches _size above 2 KB", () => {
    const tiny = { unchanged: true };
    expect(estimateTokens(tiny).approxTokens).toBeLessThan(20);
    expect(attachSizeReport(tiny)).toEqual(tiny);

    const large = { payload: "x".repeat(2_500) };
    const wrapped = attachSizeReport(large) as Record<string, unknown>;
    expect(wrapped._size).toEqual({
      bytes: expect.any(Number),
      approxTokens: expect.any(Number),
    });
  });

  it("dedupes card text against knownCards case-insensitively", () => {
    const known = makeKnownCardSet(["Goblin Welder", "  Sol Ring "]);
    expect(dedupeCardText("goblin welder", "{T}: Swap artifacts.", known)).toBe(
      TEXT_UNCHANGED_MARKER,
    );
    expect(dedupeCardText("Blood Moon", "Nonbasic lands are Mountains.", known)).toBe(
      "Nonbasic lands are Mountains.",
    );
  });

  it("projects requested fields and drops null values", () => {
    const projected = projectFields(
      { name: "Blood Moon", mv: 3, salt: 2.38, note: null, text: "Nonbasic lands are Mountains." },
      ["name", "mv", "salt", "note"],
    );
    expect(projected).toEqual({ name: "Blood Moon", mv: 3, salt: 2.38 });
  });
});
