import { describe, expect, it } from "vitest";
import { deckStats, symbolArt } from "@/modules/decks/core/client";
import { buildGuideDocument } from "../domain/build-guide";
import { DEFAULT_GUIDE_OPTIONS } from "../domain/guide-options";
import { renderGuideHtml } from "../domain/render-html";
import { testDeckLine } from "../testing/sample-deck";
import { readManaSvgGlyphs } from "./mana-svg-glyphs";

describe("readManaSvgGlyphs", () => {
  it("parses vector paths and embeds ONLY the SVG symbols used on the page", async () => {
    const glyphs = await readManaSvgGlyphs();
    for (const symbol of ["W", "U", "B", "R", "G", "C", "T", "1", "X"]) {
      const art = symbolArt(symbol);
      expect(art?.kind).toBe("single");
      if (art?.kind === "single") {
        const path = glyphs.get(art.glyph);
        expect(path?.d.length).toBeGreaterThan(10);
      }
    }

    const lines = [
      testDeckLine({
        name: "Sol Ring",
        manaCost: "{1}",
        manaValue: 1,
        typeLine: "Artifact",
        text: "{T}: Add {C}{C}.",
      }),
      testDeckLine({
        name: "Forest",
        manaCost: "",
        manaValue: 0,
        typeLine: "Basic Land — Forest",
        producedMana: ["G"],
      }),
    ];
    const guide = buildGuideDocument(
      {
        deckName: "Mono Green Test",
        format: "casual",
        ownerName: "Jack",
        lines,
        headings: [],
        stats: deckStats(lines),
        targetBracket: null,
        estimatedBracket: null,
        profile: null,
        combos: [],
        tokens: [],
        odds: null,
        generatedAt: new Date("2026-12-03T00:00:00Z"),
      },
      { ...DEFAULT_GUIDE_OPTIONS, includeOracleText: true },
    );

    const html = renderGuideHtml(guide, { glyphPaths: glyphs });
    expect(html).not.toContain("cdn.jsdelivr.net");
    expect(html).toContain('<symbol id="ms-1"');
    expect(html).toContain('<symbol id="ms-tap"');
    expect(html).toContain('<symbol id="ms-c"');
    expect(html).toContain('<symbol id="ms-g"');
    // Unused symbols are NOT embedded
    expect(html).not.toContain('<symbol id="ms-u"');
    expect(html).not.toContain('<symbol id="ms-b"');
  });
});
