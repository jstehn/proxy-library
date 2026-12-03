import { describe, expect, it } from "vitest";
import { testActor } from "@/modules/accounts/testing/actors";
import { EMPTY_DECK_PROFILE } from "@/modules/decks/core/client";
import { fixedClock } from "@/shared/kernel/testing";
import { DEFAULT_GUIDE_OPTIONS } from "../domain/guide-options";
import { inMemoryGuidePdfRenderer } from "../testing/fakes";
import { testDeckLine, testDeckView } from "../testing/sample-deck";
import { makeDeckGuide } from "./deck-guide";

const OWNER = testActor({ name: "jack" });
const VIEWER = testActor({ name: "alice" });

function sampleView() {
  return testDeckView([
    testDeckLine({
      name: "Lightning Bolt",
      quantity: 4,
      manaCost: "{R}",
      manaValue: 1,
      typeLine: "Instant",
      roles: ["removal"],
      heading: "Burn Spells",
      note: "Go face when they tap out.",
    }),
  ]);
}

describe("makeDeckGuide", () => {
  it("builds a guide for any viewer allowed to see the deck and rejects inaccessible decks", async () => {
    const pdfRenderer = inMemoryGuidePdfRenderer();
    const useCases = makeDeckGuide({
      clock: fixedClock(new Date("2026-12-03T08:00:00Z")),
      pdfRenderer,
      viewedDeck: async (actor, deckId) =>
        deckId === 42 && (actor.userId === OWNER.userId || actor.userId === VIEWER.userId)
          ? { view: sampleView(), ownerName: "Jack" }
          : null,
      publicDeck: async (token) =>
        token === "valid-token" ? { view: sampleView(), ownerName: "Jack" } : null,
      profileForViewer: async () => ({
        deckId: 42,
        deckName: "Burn",
        format: "modern",
        profile: { ...EMPTY_DECK_PROFILE, plan: "Count to 20." },
        primer: "## Mulligans\n\nKeep 2 lands.",
      }),
      publicProfile: async (token) =>
        token === "valid-token"
          ? {
              deckId: 42,
              deckName: "Burn",
              format: "modern",
              profile: { ...EMPTY_DECK_PROFILE, plan: "Count to 20." },
              primer: "## Mulligans\n\nKeep 2 lands.",
            }
          : null,
      tokenLines: async () => [],
      publicTokenLines: async () => [],
      combosFor: async () => undefined,
    });

    const viewerResult = await useCases.deckGuide(VIEWER, 42, DEFAULT_GUIDE_OPTIONS);
    expect(viewerResult.ok).toBe(true);
    if (viewerResult.ok) {
      expect(viewerResult.value.deckName).toBe("Burn");
      expect(viewerResult.value.ownerName).toBe("Jack");
    }

    const missing = await useCases.deckGuide(VIEWER, 999, DEFAULT_GUIDE_OPTIONS);
    expect(missing).toEqual({ ok: false, error: { kind: "DeckNotFound" } });

    const publicPdf = await useCases.renderPublicDeckGuidePdf("valid-token", {
      ...DEFAULT_GUIDE_OPTIONS,
      paper: "a4",
    });
    expect(publicPdf.ok).toBe(true);
    if (publicPdf.ok) {
      expect(publicPdf.value.fileName).toBe("burn-guide.pdf");
    }
    expect(pdfRenderer.calls).toHaveLength(1);
    expect(pdfRenderer.calls[0]?.paper).toBe("a4");

    const badPublic = await useCases.publicDeckGuide("revoked-token", DEFAULT_GUIDE_OPTIONS);
    expect(badPublic).toEqual({ ok: false, error: { kind: "DeckNotFound" } });
  });
});
