import { describe, expect, it } from "vitest";
import type { DeckSummary } from "@/modules/decks";
import {
  DEFAULT_DECK_FILTER_STATE,
  collectDeckTags,
  filterAndSortDecks,
  folderViewKey,
} from "./filter-decks";

function sampleDeck(overrides: Partial<DeckSummary> & { id: number; name: string }): DeckSummary {
  return {
    format: "commander",
    cards: 100,
    short: 0,
    updatedAt: "2026-11-30T10:00:00.000Z",
    origin: null,
    visibility: "private",
    usesRealCards: true,
    strictOwnership: false,
    targetBracket: null,
    folderId: null,
    tags: [],
    pinned: false,
    archived: false,
    commanders: [],
    colorIdentity: [],
    ...overrides,
  };
}

describe("filterAndSortDecks", () => {
  const decks: DeckSummary[] = [
    sampleDeck({
      id: 1,
      name: "Beza Tokens",
      updatedAt: "2026-11-28T10:00:00.000Z",
      commanders: [{ name: "Beza, the Bounding Spring", printingId: "p1" }],
      colorIdentity: ["W"],
      folderId: 10,
      tags: ["Playgroup", "Budget"],
      short: 3,
    }),
    sampleDeck({
      id: 2,
      name: "Atraxa Superfriends",
      updatedAt: "2026-11-29T10:00:00.000Z",
      commanders: [{ name: "Atraxa, Praetors' Voice", printingId: "p2" }],
      colorIdentity: ["W", "U", "B", "G"],
      pinned: true,
      tags: ["High Power"],
      short: 0,
    }),
    sampleDeck({
      id: 3,
      name: "Draft Boros",
      format: "limited",
      cards: 40,
      updatedAt: "2026-11-30T10:00:00.000Z",
      origin: { kind: "draft", draftId: 5 },
      colorIdentity: ["W", "R"],
    }),
    sampleDeck({
      id: 4,
      name: "Old Kozilek",
      updatedAt: "2026-11-20T10:00:00.000Z",
      archived: true,
      colorIdentity: [],
      tags: ["Eldrazi"],
    }),
  ];

  it("hides archived decks by default and floats pinned decks first", () => {
    const result = filterAndSortDecks(decks, DEFAULT_DECK_FILTER_STATE);
    expect(result.map((deck) => deck.id)).toEqual([2, 3, 1]);
  });

  it("filters by folder view (folder, unfiled, drafts, archived)", () => {
    expect(
      filterAndSortDecks(decks, {
        ...DEFAULT_DECK_FILTER_STATE,
        folderView: folderViewKey(10),
      }).map((deck) => deck.id),
    ).toEqual([1]);
    expect(
      filterAndSortDecks(decks, { ...DEFAULT_DECK_FILTER_STATE, folderView: "unfiled" }).map(
        (deck) => deck.id,
      ),
    ).toEqual([2, 3]);
    expect(
      filterAndSortDecks(decks, { ...DEFAULT_DECK_FILTER_STATE, folderView: "drafts" }).map(
        (deck) => deck.id,
      ),
    ).toEqual([3]);
    expect(
      filterAndSortDecks(decks, { ...DEFAULT_DECK_FILTER_STATE, folderView: "archived" }).map(
        (deck) => deck.id,
      ),
    ).toEqual([4]);
  });

  it("searches by deck name, commander name, and tags", () => {
    expect(
      filterAndSortDecks(decks, { ...DEFAULT_DECK_FILTER_STATE, query: "bounding" }).map(
        (deck) => deck.id,
      ),
    ).toEqual([1]);
    expect(
      filterAndSortDecks(decks, { ...DEFAULT_DECK_FILTER_STATE, query: "budget" }).map(
        (deck) => deck.id,
      ),
    ).toEqual([1]);
  });

  it("filters by color identity, ownership, tag, and sorts", () => {
    expect(
      filterAndSortDecks(decks, { ...DEFAULT_DECK_FILTER_STATE, colors: ["W", "U"] }).map(
        (deck) => deck.id,
      ),
    ).toEqual([2]);
    expect(
      filterAndSortDecks(decks, {
        ...DEFAULT_DECK_FILTER_STATE,
        folderView: "archived",
        colors: ["C"],
      }).map((deck) => deck.id),
    ).toEqual([4]);
    expect(
      filterAndSortDecks(decks, { ...DEFAULT_DECK_FILTER_STATE, ownership: "short" }).map(
        (deck) => deck.id,
      ),
    ).toEqual([1]);
    expect(
      filterAndSortDecks(decks, { ...DEFAULT_DECK_FILTER_STATE, sort: "name" }).map(
        (deck) => deck.id,
      ),
    ).toEqual([2, 1, 3]);
  });

  it("collects unique tags sorted alphabetically", () => {
    expect(collectDeckTags(decks)).toEqual(["Budget", "Eldrazi", "High Power", "Playgroup"]);
  });
});
