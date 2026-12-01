import type { DeckSummary, Format } from "@/modules/decks";
import type { ManaColor } from "@/shared/mtg";

export type FolderViewKey = "all" | "unfiled" | "drafts" | "archived" | `folder:${number}`;
export type OwnershipFilter = "all" | "owned" | "short";
export type DeckSort = "updated" | "name" | "cards" | "short";
export type ColorFilter = ManaColor | "C";

export type DeckFilterState = Readonly<{
  folderView: FolderViewKey;
  query: string;
  selectedFormat: Format | null;
  colors: readonly ColorFilter[];
  tag: string;
  ownership: OwnershipFilter;
  pinnedOnly: boolean;
  sort: DeckSort;
}>;

export const DEFAULT_DECK_FILTER_STATE: DeckFilterState = {
  folderView: "all",
  query: "",
  selectedFormat: null,
  colors: [],
  tag: "",
  ownership: "all",
  pinnedOnly: false,
  sort: "updated",
};

export function folderViewKey(folderId: number): FolderViewKey {
  return `folder:${folderId}`;
}

export function actionErrorMessage(
  error: string | Readonly<{ kind: "InvalidInput"; issues: readonly string[] }>,
): string {
  return typeof error === "string" ? error : (error.issues[0] ?? "Invalid input.");
}

export function folderIdFromView(view: FolderViewKey): number | null {
  if (!view.startsWith("folder:")) return null;
  const parsed = Number(view.slice("folder:".length));
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function hasActiveToolbarFilters(state: DeckFilterState): boolean {
  return (
    state.query.trim() !== "" ||
    state.selectedFormat !== null ||
    state.colors.length > 0 ||
    state.tag !== "" ||
    state.ownership !== "all" ||
    state.pinnedOnly
  );
}

/** Unique tags used across all decks, sorted alphabetically (case-insensitive). */
export function collectDeckTags(decks: readonly DeckSummary[]): string[] {
  const byLower = new Map<string, string>();
  for (const deck of decks) {
    for (const tag of deck.tags) {
      const key = tag.toLowerCase();
      if (!byLower.has(key)) byLower.set(key, tag);
    }
  }
  return [...byLower.values()].sort((left, right) =>
    left.localeCompare(right, undefined, { sensitivity: "base" }),
  );
}

function matchesFolderView(deck: DeckSummary, folderView: FolderViewKey): boolean {
  if (folderView === "archived") return deck.archived;
  if (deck.archived) return false;
  if (folderView === "all") return true;
  if (folderView === "unfiled") return deck.folderId === null;
  if (folderView === "drafts") return deck.origin !== null;
  const targetFolderId = folderIdFromView(folderView);
  return targetFolderId !== null && deck.folderId === targetFolderId;
}

function matchesColors(
  deckColors: readonly ManaColor[],
  selectedColors: readonly ColorFilter[],
): boolean {
  if (selectedColors.length === 0) return true;
  if (selectedColors.includes("C")) {
    return deckColors.length === 0 && selectedColors.length === 1;
  }
  return selectedColors.every((color) => deckColors.includes(color as ManaColor));
}

function matchesQuery(deck: DeckSummary, loweredQuery: string): boolean {
  if (loweredQuery === "") return true;
  if (deck.name.toLowerCase().includes(loweredQuery)) return true;
  if (deck.commanders.some((commander) => commander.name.toLowerCase().includes(loweredQuery))) {
    return true;
  }
  return deck.tags.some((tag) => tag.toLowerCase().includes(loweredQuery));
}

function compareBySort(left: DeckSummary, right: DeckSummary, sort: DeckSort): number {
  if (left.pinned !== right.pinned) return left.pinned ? -1 : 1;
  if (sort === "name") {
    const byName = left.name.localeCompare(right.name, undefined, { sensitivity: "base" });
    if (byName !== 0) return byName;
  } else if (sort === "cards") {
    if (left.cards !== right.cards) return right.cards - left.cards;
  } else if (sort === "short") {
    if (left.short !== right.short) return right.short - left.short;
  }
  const byUpdated = right.updatedAt.localeCompare(left.updatedAt);
  return byUpdated !== 0 ? byUpdated : right.id - left.id;
}

export function filterAndSortDecks(
  decks: readonly DeckSummary[],
  state: DeckFilterState,
): DeckSummary[] {
  const loweredQuery = state.query.trim().toLowerCase();
  const loweredTag = state.tag.trim().toLowerCase();

  return decks
    .filter((deck) => {
      if (!matchesFolderView(deck, state.folderView)) return false;
      if (state.selectedFormat !== null && deck.format !== state.selectedFormat) return false;
      if (state.pinnedOnly && !deck.pinned) return false;
      if (state.ownership === "owned" && deck.short > 0) return false;
      if (state.ownership === "short" && deck.short === 0) return false;
      if (loweredTag !== "" && !deck.tags.some((tag) => tag.toLowerCase() === loweredTag)) {
        return false;
      }
      if (!matchesColors(deck.colorIdentity, state.colors)) return false;
      return matchesQuery(deck, loweredQuery);
    })
    .sort((left, right) => compareBySort(left, right, state.sort));
}
