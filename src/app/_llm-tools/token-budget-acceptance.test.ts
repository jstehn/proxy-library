import { describe, expect, it } from "vitest";
import type { DeckChangePreview } from "@/modules/decks";
import { makeJovenChandlerFixture } from "@/modules/decks/analysis/testing/joven-chandler-fixture";
import { createDeckRevisionStore, diffDeckRevisions, snapshotDeckLines } from "./deck-revisions";
import { presentChangePreview } from "./present/deck-preview";
import { presentGetDeck } from "./present/get-deck";
import { estimateTokens, projectFields } from "./token-budget";

describe("MCP token-budget acceptance checks (design doc 80 §10)", () => {
  it("notes-only edit_deck on 75 cards returns under 300 tokens", () => {
    const fixture = makeJovenChandlerFixture();
    const seventyFiveMetadataChanges = Array.from({ length: 75 }, (_, index) => ({
      oracleId: `oracle-card-${index}`,
      name: `Card ${index + 1}`,
      board: "main" as const,
      beforeQuantity: 1,
      afterQuantity: 1,
    }));
    const preview: DeckChangePreview = {
      deck: { id: fixture.view.deck.id, name: fixture.view.deck.name, format: "commander" },
      fingerprint: fixture.overview.fingerprint,
      format: "commander",
      targetSize: { cards: 100, exact: true },
      targetBracket: 3,
      before: {
        stats: fixture.overview.stats,
        problems: [],
        bracket: null,
        shortTotal: 0,
      },
      after: {
        stats: fixture.overview.stats,
        problems: [],
        bracket: null,
        shortTotal: 0,
      },
      changes: seventyFiveMetadataChanges,
      problems: { added: [], resolved: [], remaining: [] },
      roles: [],
      newlyMetRoles: [],
      newlyMissedRoles: [],
      newlyShort: [],
      priceDeltaCents: 0,
      bracket: { before: null, after: null, warningAfter: null },
    };

    const payload = presentChangePreview(preview, {
      saved: false,
      fingerprint: fixture.overview.fingerprint,
    });
    expect(payload).toMatchObject({ metadataUpdated: "75 notes/metadata updated" });
    expect(estimateTokens(payload).approxTokens).toBeLessThan(300);
  });

  it("unchanged get_deck with ifNoneMatch returns under 20 tokens", () => {
    const payload = presentGetDeck(
      { unchanged: true },
      { view: "compact", includeText: false, include: [] },
    );
    expect(payload).toEqual({ unchanged: true });
    expect(estimateTokens(payload).approxTokens).toBeLessThan(20);
  });

  it("default get_deck on the 100-card Joven & Chandler fixture deck stays under 2,500 tokens", () => {
    const fixture = makeJovenChandlerFixture();
    const payload = presentGetDeck(
      { overview: fixture.overview },
      { view: "compact", includeText: false, include: [] },
    );
    const size = estimateTokens(payload);
    expect(size.approxTokens).toBeLessThan(2500);
  });

  it("fields projection on get_deck returns only requested columns including salt", () => {
    const fixture = makeJovenChandlerFixture();
    const saltByOracleId = new Map(
      [...fixture.saltByOracleId.entries()].map(([id, entry]) => [id, entry.salt]),
    );
    const payload = presentGetDeck(
      { overview: fixture.overview, saltByOracleId },
      { view: "compact", includeText: false, include: [], fields: ["name", "mv", "salt"] },
    ) as { cards: Array<Record<string, unknown>> };

    expect(payload.cards.length).toBe(fixture.view.lines.length);
    const bloodMoon = payload.cards.find((card) => card.name === "Blood Moon");
    expect(bloodMoon).toEqual({ name: "Blood Moon", mv: 3, salt: 2.38 });
  });

  it("projectFields resolves mv from manaValue across get_cards/search_cards records", () => {
    expect(
      projectFields({ name: "Sol Ring", manaValue: 1, salt: 0.7 }, ["name", "mv", "salt"]),
    ).toEqual({ name: "Sol Ring", mv: 1, salt: 0.7 });
  });

  it("sinceFingerprint revision diff stays tiny compared to full deck payload", () => {
    const fixture = makeJovenChandlerFixture();
    const store = createDeckRevisionStore();
    store.record("user-1", fixture.view.deck.id, "fp-before", fixture.view.lines);
    const updatedLines = fixture.view.lines.filter((line) => line.name !== "Blood Moon");
    const previous = store.get("user-1", fixture.view.deck.id, "fp-before");
    if (previous === undefined) throw new Error("expected cached revision");
    const diff = diffDeckRevisions(previous, snapshotDeckLines("fp-after", updatedLines));
    const payload = presentGetDeck(
      { overview: fixture.overview, revisionDiff: diff },
      { view: "compact", includeText: false, include: [] },
    );
    expect(diff.removed).toEqual(["Blood Moon (-1, main)"]);
    expect(estimateTokens(payload).approxTokens).toBeLessThan(150);
  });
});
