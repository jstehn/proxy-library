"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState, useSyncExternalStore, useTransition } from "react";
import type { DeckFolderSummary, DeckSummary, Format } from "@/modules/decks";
import { Button } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { Alert } from "@/ui/form";
import { ManaStylesheet } from "@/ui/mtg/mana";
import { duplicateDeckToListAction, organizeDeckAction } from "../organization-actions";
import type { DeckQuickHandlers } from "./deck-actions-menu";
import { DeckCard } from "./deck-card";
import { DeleteDeckDialog, EditTagsDialog, MoveFolderDialog } from "./deck-organization-dialogs";
import { DeckRow } from "./deck-row";
import { DecksToolbar, type ViewMode } from "./decks-toolbar";
import {
  DEFAULT_DECK_FILTER_STATE,
  actionErrorMessage,
  collectDeckTags,
  filterAndSortDecks,
  folderViewKey,
  hasActiveToolbarFilters,
  type DeckFilterState,
  type FolderViewKey,
} from "./filter-decks";
import { ManageFoldersDialog } from "./manage-folders-dialog";

const VIEW_MODE_STORAGE_KEY = "decks:view-mode";
const VIEW_MODE_EVENT = "decks:view-mode-change";

function subscribeViewMode(onStoreChange: () => void): () => void {
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(VIEW_MODE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(VIEW_MODE_EVENT, onStoreChange);
  };
}

function readViewModeSnapshot(): ViewMode {
  try {
    return window.localStorage.getItem(VIEW_MODE_STORAGE_KEY) === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
}

function serverViewModeSnapshot(): ViewMode {
  return "grid";
}

type DecksBrowserProps = Readonly<{
  decks: readonly DeckSummary[];
  folders: readonly DeckFolderSummary[];
  initialFolderView?: FolderViewKey;
}>;

export function DecksBrowser(props: DecksBrowserProps) {
  const { decks, folders, initialFolderView = "all" } = props;
  const router = useRouter();
  const [filters, setFilters] = useState<DeckFilterState>(() => ({
    ...DEFAULT_DECK_FILTER_STATE,
    folderView: initialFolderView,
  }));
  const viewMode = useSyncExternalStore(
    subscribeViewMode,
    readViewModeSnapshot,
    serverViewModeSnapshot,
  );
  const [manageFoldersOpen, setManageFoldersOpen] = useState(false);
  const [movingDeck, setMovingDeck] = useState<DeckSummary | null>(null);
  const [editingTagsDeck, setEditingTagsDeck] = useState<DeckSummary | null>(null);
  const [deletingDeck, setDeletingDeck] = useState<DeckSummary | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function chooseViewMode(next: ViewMode) {
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, next);
      window.dispatchEvent(new Event(VIEW_MODE_EVENT));
    } catch {
      // Ignore storage write errors.
    }
  }

  const folderNameById = useMemo(
    () => new Map(folders.map((folder) => [folder.id, folder.name])),
    [folders],
  );

  const counts = useMemo(() => {
    let active = 0;
    let unfiled = 0;
    let drafts = 0;
    let archived = 0;
    let pinned = 0;
    const byFolder = new Map<number, number>();
    const formatsPresent = new Set<Format>();

    for (const deck of decks) {
      formatsPresent.add(deck.format);
      if (deck.archived) {
        archived++;
        continue;
      }
      active++;
      if (deck.pinned) pinned++;
      if (deck.origin !== null) drafts++;
      if (deck.folderId === null) {
        unfiled++;
      } else {
        byFolder.set(deck.folderId, (byFolder.get(deck.folderId) ?? 0) + 1);
      }
    }
    return {
      active,
      unfiled,
      drafts,
      archived,
      pinned,
      byFolder,
      formatsPresent: [...formatsPresent],
    };
  }, [decks]);

  const allTags = useMemo(() => collectDeckTags(decks), [decks]);
  const activeFolderView =
    filters.folderView.startsWith("folder:") &&
    !folders.some((folder) => folderViewKey(folder.id) === filters.folderView)
      ? "all"
      : filters.folderView;

  const effectiveFilters = useMemo(
    () =>
      activeFolderView === filters.folderView
        ? filters
        : { ...filters, folderView: activeFolderView },
    [filters, activeFolderView],
  );

  const visibleDecks = useMemo(
    () => filterAndSortDecks(decks, effectiveFilters),
    [decks, effectiveFilters],
  );

  function refreshList() {
    router.refresh();
  }

  function runQuickAction(
    run: () => Promise<
      | { ok: true }
      | { ok: false; error: string | { kind: "InvalidInput"; issues: readonly string[] } }
    >,
  ) {
    setActionError(null);
    startTransition(async () => {
      const result = await run();
      if (!result.ok) {
        setActionError(actionErrorMessage(result.error));
        return;
      }
      refreshList();
    });
  }

  const handlers: DeckQuickHandlers = {
    onTogglePin: (deck) =>
      runQuickAction(() => organizeDeckAction({ deckId: deck.id, pinned: !deck.pinned })),
    onMoveFolder: (deck) => {
      setActionError(null);
      setMovingDeck(deck);
    },
    onEditTags: (deck) => {
      setActionError(null);
      setEditingTagsDeck(deck);
    },
    onDuplicate: (deck) => runQuickAction(() => duplicateDeckToListAction({ deckId: deck.id })),
    onToggleArchive: (deck) =>
      runQuickAction(() => organizeDeckAction({ deckId: deck.id, archived: !deck.archived })),
    onRequestDelete: (deck) => {
      setActionError(null);
      setDeletingDeck(deck);
    },
  };

  function folderPillClass(selected: boolean): string {
    return selected
      ? "bg-accent text-accent-foreground rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors"
      : "border-line text-muted hover:bg-surface hover:text-foreground rounded-full border px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors";
  }

  function itemPropsFor(deck: DeckSummary) {
    return {
      deck,
      folderName: deck.folderId === null ? null : (folderNameById.get(deck.folderId) ?? null),
      busy: pending,
      onSelectTag: (tag: string) => setFilters((previous) => ({ ...previous, tag })),
      onSelectFolder: (folderId: number) =>
        setFilters((previous) => ({ ...previous, folderView: folderViewKey(folderId) })),
      handlers,
    };
  }

  const filtersActive = hasActiveToolbarFilters(effectiveFilters);

  return (
    <div className="flex flex-col gap-4">
      <ManaStylesheet />

      {actionError !== null && <Alert tone="error">{actionError}</Alert>}

      <div className="flex flex-wrap items-center gap-2">
        <nav
          aria-label="Deck folders"
          className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            aria-pressed={activeFolderView === "all"}
            className={folderPillClass(activeFolderView === "all")}
            onClick={() => setFilters((previous) => ({ ...previous, folderView: "all" }))}
          >
            All ({counts.active})
          </button>
          {folders.length > 0 && (
            <button
              type="button"
              aria-pressed={activeFolderView === "unfiled"}
              className={folderPillClass(activeFolderView === "unfiled")}
              onClick={() => setFilters((previous) => ({ ...previous, folderView: "unfiled" }))}
            >
              Unfiled ({counts.unfiled})
            </button>
          )}
          {folders.map((folder) => {
            const key = folderViewKey(folder.id);
            const folderCount = counts.byFolder.get(folder.id) ?? 0;
            return (
              <button
                key={folder.id}
                type="button"
                aria-pressed={activeFolderView === key}
                className={folderPillClass(activeFolderView === key)}
                onClick={() => setFilters((previous) => ({ ...previous, folderView: key }))}
              >
                {folder.name} ({folderCount})
              </button>
            );
          })}
          {counts.drafts > 0 && (
            <button
              type="button"
              aria-pressed={activeFolderView === "drafts"}
              className={folderPillClass(activeFolderView === "drafts")}
              onClick={() => setFilters((previous) => ({ ...previous, folderView: "drafts" }))}
            >
              Drafts ({counts.drafts})
            </button>
          )}
          {counts.archived > 0 && (
            <button
              type="button"
              aria-pressed={activeFolderView === "archived"}
              className={folderPillClass(activeFolderView === "archived")}
              onClick={() => setFilters((previous) => ({ ...previous, folderView: "archived" }))}
            >
              Archived ({counts.archived})
            </button>
          )}
        </nav>
        <Button
          type="button"
          variant="secondary"
          size="xs"
          onClick={() => setManageFoldersOpen(true)}
        >
          Manage folders
        </Button>
      </div>

      {decks.length > 0 && (
        <DecksToolbar
          filters={effectiveFilters}
          onChangeFilters={setFilters}
          formatsPresent={counts.formatsPresent}
          allTags={allTags}
          pinnedCount={counts.pinned}
          visibleCount={visibleDecks.length}
          viewMode={viewMode}
          onChooseViewMode={chooseViewMode}
        />
      )}

      {decks.length === 0 ? (
        <EmptyState>No decks yet. Create your first deck above to start building.</EmptyState>
      ) : visibleDecks.length === 0 ? (
        <EmptyState>
          <div className="flex flex-col items-center gap-2">
            <span>
              {activeFolderView === "archived"
                ? "No archived decks match these filters."
                : "No decks match these filters."}
            </span>
            {(filtersActive || activeFolderView !== "all") && (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => setFilters({ ...DEFAULT_DECK_FILTER_STATE, sort: filters.sort })}
              >
                Show all active decks
              </Button>
            )}
          </div>
        </EmptyState>
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleDecks.map((deck) => (
            <DeckCard key={deck.id} {...itemPropsFor(deck)} />
          ))}
        </div>
      ) : (
        <Card as="ul" divided>
          {visibleDecks.map((deck) => (
            <DeckRow key={deck.id} {...itemPropsFor(deck)} />
          ))}
        </Card>
      )}

      <ManageFoldersDialog
        open={manageFoldersOpen}
        onClose={() => setManageFoldersOpen(false)}
        folders={folders}
        countsByFolderId={counts.byFolder}
        onChanged={refreshList}
      />

      <MoveFolderDialog
        key={movingDeck?.id ?? "move-none"}
        deck={movingDeck}
        folders={folders}
        onClose={() => setMovingDeck(null)}
        onChanged={refreshList}
      />

      <EditTagsDialog
        key={editingTagsDeck?.id ?? "tags-none"}
        deck={editingTagsDeck}
        suggestedTags={allTags}
        onClose={() => setEditingTagsDeck(null)}
        onChanged={refreshList}
      />

      <DeleteDeckDialog
        key={deletingDeck?.id ?? "delete-none"}
        deck={deletingDeck}
        onClose={() => setDeletingDeck(null)}
        onChanged={refreshList}
      />
    </div>
  );
}
