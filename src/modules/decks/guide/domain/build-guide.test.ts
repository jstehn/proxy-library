import { describe, expect, it } from "vitest";
import { deckStats, EMPTY_DECK_PROFILE, type DeckLine } from "@/modules/decks/core/client";
import { testDeckLine } from "../testing/sample-deck";
import { buildGuideDocument, type GuideInput } from "./build-guide";
import { DEFAULT_GUIDE_OPTIONS } from "./guide-options";
import { renderGuideHtml } from "./render-html";
import { renderGuideMarkdown } from "./render-markdown";

function sampleInput(): GuideInput {
  const lines: DeckLine[] = [
    testDeckLine({
      name: "Talrand, Sky Summoner",
      board: "commander",
      manaCost: "{2}{U}{U}",
      manaValue: 4,
      typeLine: "Legendary Creature — Merfolk Wizard",
    }),
    testDeckLine({
      name: "Sol Ring",
      manaCost: "{1}",
      manaValue: 1,
      typeLine: "Artifact",
      text: "{T}: Add {C}{C}.",
      heading: "Fast Mana",
      roles: ["ramp"],
      note: "Keep almost any hand with this.",
    }),
    testDeckLine({
      name: "Arcane Signet",
      manaCost: "{2}",
      manaValue: 2,
      typeLine: "Artifact",
      heading: "Fast Mana",
      roles: ["ramp"],
    }),
    testDeckLine({
      name: "Counterspell",
      manaCost: "{U}{U}",
      manaValue: 2,
      typeLine: "Instant",
      roles: ["counter"],
      note: "Save for board wipes.",
    }),
    testDeckLine({
      name: "Opt",
      manaCost: "{U}",
      manaValue: 1,
      typeLine: "Instant",
      roles: ["draw"],
    }),
    testDeckLine({
      name: "Island",
      quantity: 34,
      manaCost: "",
      manaValue: 0,
      typeLine: "Basic Land — Island",
      producedMana: ["U"],
      isBasicLand: true,
    }),
    testDeckLine({
      name: "Mystical Tutor",
      board: "maybe",
      manaCost: "{U}",
      manaValue: 1,
      typeLine: "Instant",
      roles: ["tutor"],
    }),
  ];

  return {
    deckName: "Talrand Tempo <Test>",
    format: "commander",
    ownerName: "Jack",
    lines,
    headings: ["Fast Mana"],
    stats: deckStats(lines),
    targetBracket: 3,
    estimatedBracket: { low: 4, high: 5 },
    profile: {
      deckId: 7,
      deckName: "Talrand Tempo <Test>",
      format: "commander",
      profile: {
        ...EMPTY_DECK_PROFILE,
        plan: "Cast cheap cantrips to flood the board with Drake tokens.",
        winCons: ["Overrun with flying 2/2 Drakes"],
        keyCards: [{ cardName: "Counterspell", reason: "Protects Talrand" }],
        avoid: [{ cardName: "Rhystic Study", reason: "Too salty for the pod" }],
        declaredCombos: ["Isochron Scepter + Dramatic Reversal"],
        mulligan: "Look for 3 lands and at least one cantrip.",
      },
      primer:
        "# Talrand Tempo <Test>\n\n## Early Game\n\n1. Deploy [[Sol Ring]]\n2. **Hold up** [[Counterspell]]\n\n- Cast cantrips on end step",
    },
    combos: [],
    tokens: [
      {
        oracleId: "tok-drake",
        name: "Drake",
        madeBy: ["Talrand, Sky Summoner"],
        boards: ["commander"],
        art: {
          id: "tok-1",
          oracleId: "tok-drake",
          name: "Drake",
          setCode: "tm21",
          setName: "Core Set 2021 Tokens",
          collectorNumber: "1",
          layout: "token",
          colors: ["U"],
          faces: [],
          artist: null,
          releasedAt: "2020-07-03",
          hasBack: false,
        },
        defaultArtId: "tok-1",
        artChosen: false,
        included: true,
      },
    ],
    odds: null,
    generatedAt: new Date("2026-12-03T12:00:00Z"),
  };
}

describe("buildGuideDocument & emitters", () => {
  it("groups by assigned headings sorted by cost, then card type sorted by cost by default", () => {
    const document = buildGuideDocument(sampleInput(), DEFAULT_GUIDE_OPTIONS);
    const listSection = document.sections.find((section) => section.kind === "deckList");
    expect(listSection?.kind).toBe("deckList");
    if (listSection?.kind !== "deckList") return;

    expect(listSection.commanders.map((card) => card.name)).toEqual(["Talrand, Sky Summoner"]);
    expect(listSection.groups.map((group) => group.title)).toEqual([
      "Fast Mana",
      "Instants",
      "Lands",
    ]);
    expect(listSection.groups[0]?.lines.map((card) => card.name)).toEqual([
      "Sol Ring",
      "Arcane Signet",
    ]);
    expect(listSection.groups[1]?.lines.map((card) => card.name)).toEqual(["Opt", "Counterspell"]);
    expect(listSection.groups[0]?.lines[0]?.note).toBe("Keep almost any hand with this.");
    expect(document.sections.some((section) => section.kind === "avoid")).toBe(false);
  });

  it("omits card notes when includeCardNotes is false and includes avoid/maybeboard when enabled", () => {
    const document = buildGuideDocument(sampleInput(), {
      ...DEFAULT_GUIDE_OPTIONS,
      includeCardNotes: false,
      includeAvoid: true,
      includeMaybeboard: true,
    });
    const listSection = document.sections.find((section) => section.kind === "deckList");
    expect(listSection?.kind).toBe("deckList");
    if (listSection?.kind === "deckList") {
      expect(
        listSection.groups.every((group) => group.lines.every((card) => card.note === null)),
      ).toBe(true);
      expect(listSection.groups.some((group) => group.title === "Maybeboard")).toBe(true);
    }
    expect(document.sections.some((section) => section.kind === "avoid")).toBe(true);

    const markdown = renderGuideMarkdown(document);
    expect(markdown).not.toContain("Keep almost any hand with this.");
    expect(markdown).toContain("## Cards to Avoid");
    expect(markdown).toContain("Rhystic Study");
  });

  it("emits Markdown with TOC, primer, deck list, and card notes", () => {
    const document = buildGuideDocument(sampleInput(), DEFAULT_GUIDE_OPTIONS);
    const markdown = renderGuideMarkdown(document);

    expect(markdown).toContain("# Talrand Tempo <Test>");
    expect(markdown).toContain("**Estimated Bracket:** 4–5");
    expect(markdown).not.toContain("cEDH");
    expect(markdown).toContain("## Contents");
    expect(markdown).toContain("### Early Game");
    expect(markdown).toContain("[[Sol Ring]]");
    expect(markdown).toContain("- 1x **Sol Ring** `{1}` — *Keep almost any hand with this.*");
    expect(markdown).toContain("## Tokens & Emblems");
    expect(markdown).toContain("**Drake** — made by Talrand, Sky Summoner");
  });

  it("emits XSS-safe standalone HTML with internal [[Card Name]] anchor links", () => {
    const document = buildGuideDocument(sampleInput(), DEFAULT_GUIDE_OPTIONS);
    const html = renderGuideHtml(document);

    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("Talrand Tempo &lt;Test&gt;");
    expect(html).not.toContain("<Test>");
    expect(html).toContain("@media print");
    const solRingAnchor = document.cardAnchors.get("sol ring");
    expect(solRingAnchor).toBeDefined();
    expect(html).toContain(`href="#${solRingAnchor}"`);
    // Land produced mana renders with mana-font icon + text fallback; oracle text is off by default
    expect(html).toContain("ms-u");
    expect(html).toContain('<span class="mana-fallback">{U}</span>');
    expect(html).not.toContain("{T}: Add");
  });

  it("includes oracle text across Markdown and HTML only when includeOracleText is enabled", () => {
    const document = buildGuideDocument(sampleInput(), {
      ...DEFAULT_GUIDE_OPTIONS,
      includeOracleText: true,
    });
    const markdown = renderGuideMarkdown(document);
    const html = renderGuideHtml(document);

    expect(markdown).toContain("*Artifact* — {T}: Add {C}{C}.");
    expect(markdown).toContain("- 34x **Island** → `{U}`");
    expect(html).toContain("ms-tap");
    expect(html).toContain("ms-c");
    expect(html).toContain('<span class="mana-fallback">{T}</span>');
  });

  it("renders inline code, fenced code blocks, and Markdown formatting safely in HTML export", () => {
    const base = sampleInput();
    if (base.profile === null) throw new Error("expected sample profile");
    const input: GuideInput = {
      ...base,
      profile: {
        ...base.profile,
        profile: {
          ...base.profile.profile,
          plan: "Sequence `T1 Sol Ring` into *tempo* and **card advantage**.",
          mulligan: "Keep hands with `2-3 lands` and ~~slow~~ *cheap* cantrips.",
        },
        primer: [
          "## Lines",
          "",
          "Cast `[[Sol Ring]]` on turn 1, then *hold* ~~greed~~ [guide](https://example.com/guide).",
          "",
          "```mtg",
          "T1: Island -> Sol Ring (<script>)",
          "T2: Talrand",
          "```",
          "",
          "> Always leave `{U}{U}` open for [[Counterspell]].",
          "",
          "---",
        ].join("\n"),
      },
    };

    const document = buildGuideDocument(input, DEFAULT_GUIDE_OPTIONS);
    const html = renderGuideHtml(document);

    expect(html).toContain("<code>T1 Sol Ring</code>");
    expect(html).toContain("<em>tempo</em>");
    expect(html).toContain("<strong>card advantage</strong>");
    expect(html).toContain("<code>2-3 lands</code>");
    expect(html).toContain("<del>slow</del>");
    expect(html).toContain("<code>[[Sol Ring]]</code>");
    expect(html).toContain(
      '<a href="https://example.com/guide" rel="noopener noreferrer">guide</a>',
    );
    expect(html).toContain(
      '<pre><code class="language-mtg">T1: Island -&gt; Sol Ring (&lt;script&gt;)\nT2: Talrand</code></pre>',
    );
    expect(html).not.toContain("<script>)\n");
    expect(html).toContain("<blockquote><p>Always leave <code>{U}{U}</code> open for ");
    expect(html).toContain("<hr>");
  });
});
