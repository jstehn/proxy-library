import { PDFDict, PDFDocument, PDFName, PDFNumber } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { deckStats, EMPTY_DECK_PROFILE, type DeckLine } from "@/modules/decks/core/client";
import { buildGuideDocument } from "../domain/build-guide";
import { DEFAULT_GUIDE_OPTIONS } from "../domain/guide-options";
import { testDeckLine } from "../testing/sample-deck";
import { pdfLibGuideRenderer } from "./pdf-lib-guide-renderer";

function makeLines(count: number): DeckLine[] {
  const lines: DeckLine[] = [
    testDeckLine({
      name: "Atraxa, Praetors' Voice",
      board: "commander",
      manaCost: "{G}{W}{U}{B}",
      manaValue: 4,
      typeLine: "Legendary Creature — Phyrexian Angel Horror",
      note: "Proliferate every end step.",
    }),
  ];
  for (let index = 1; index <= count; index += 1) {
    const isHybrid = index % 5 === 0;
    lines.push(
      testDeckLine({
        name: `Sample Spell ${index}`,
        manaCost: index > 45 ? "" : isHybrid ? "{1}{W/U}{B/G}" : `{${index % 5}}{U}`,
        manaValue: index > 45 ? 0 : (index % 5) + 1,
        typeLine: index > 45 ? "Land" : index % 2 === 0 ? "Creature — Wizard" : "Instant",
        producedMana: index > 45 ? ["G", "W", "R"] : [],
        text: index <= 5 ? "{T}: Proliferate. Draw a card." : "",
        roles: index % 3 === 0 ? ["ramp"] : ["draw"],
        heading: index <= 10 ? "Core Engine" : null,
        note: index <= 5 ? "Key piece — protect this on turns 3–5." : null,
      }),
    );
  }
  return lines;
}

describe("pdfLibGuideRenderer", () => {
  it("renders a multi-page bookmarked PDF with embedded mana pips and /Outlines", async () => {
    const lines = makeLines(55);
    const guide = buildGuideDocument(
      {
        deckName: "Atraxa — Proliferate Guide",
        format: "commander",
        ownerName: "Jack",
        lines,
        headings: ["Core Engine"],
        stats: deckStats(lines),
        targetBracket: 3,
        estimatedBracket: { low: 3, high: 3 },
        profile: {
          deckId: 1,
          deckName: "Atraxa — Proliferate Guide",
          format: "commander",
          profile: {
            ...EMPTY_DECK_PROFILE,
            plan: "Stick counters early and snowball with Atraxa.",
            winCons: ["Planeswalker ultimates", "Overwhelming +1/+1 counters"],
            keyCards: [{ cardName: "Sample Spell 1", reason: "Starts the engine" }],
            mulligan: "Keep 3 lands and ramp.",
          },
          primer:
            "## Turns 1–3\n\nRamp into [[Atraxa, Praetors' Voice]] and **deploy** [[Sample Spell 1]].\n\n## Late Game\n\n- Proliferate every turn\n- Hold up interaction",
        },
        combos: [
          {
            id: "c1",
            cards: ["Sample Spell 1", "Sample Spell 2"],
            produces: ["Infinite mana"],
            forces: 4,
          },
        ],
        tokens: [],
        odds: null,
        generatedAt: new Date("2026-12-03T00:00:00Z"),
      },
      { ...DEFAULT_GUIDE_OPTIONS, includeOracleText: true },
    );

    const renderer = pdfLibGuideRenderer();
    const bytes = await renderer.render(guide, "letter");

    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBeGreaterThan(1);

    expect(loaded.catalog.get(PDFName.of("PageMode"))).toBe(PDFName.of("UseOutlines"));
    const outlines = loaded.catalog.lookup(PDFName.of("Outlines"), PDFDict);
    expect(outlines.get(PDFName.of("Type"))).toBe(PDFName.of("Outlines"));
    const count = outlines.lookup(PDFName.of("Count"), PDFNumber).asNumber();
    expect(count).toBeGreaterThanOrEqual(guide.sections.length);
  });
});
