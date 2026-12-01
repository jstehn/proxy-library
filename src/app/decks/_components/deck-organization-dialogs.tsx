"use client";
import { useState, useTransition } from "react";
import type { DeckFolderSummary, DeckSummary } from "@/modules/decks";
import {
  MAX_DECK_ORGANIZATION_TAGS,
  MAX_DECK_ORGANIZATION_TAG_LENGTH,
  normalizeDeckTags,
} from "@/modules/decks/client";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Input } from "@/ui/field";
import { Alert } from "@/ui/form";
import { deleteDeckFromListAction, organizeDeckAction } from "../organization-actions";
import { actionErrorMessage } from "./filter-decks";

type MoveFolderDialogProps = Readonly<{
  deck: DeckSummary | null;
  folders: readonly DeckFolderSummary[];
  onClose: () => void;
  onChanged: () => void;
}>;

export function MoveFolderDialog(props: MoveFolderDialogProps) {
  const { deck, folders, onClose, onChanged } = props;
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function moveTo(folderId: number | null) {
    if (deck === null) return;
    setError(null);
    startTransition(async () => {
      const result = await organizeDeckAction({ deckId: deck.id, folderId });
      if (!result.ok) {
        setError(actionErrorMessage(result.error));
        return;
      }
      onChanged();
      onClose();
    });
  }

  return (
    <Dialog
      open={deck !== null}
      onClose={onClose}
      title={deck === null ? "Move to folder" : `Move "${deck.name}"`}
      size="sm"
      showCloseButton
    >
      <div className="flex flex-col gap-2">
        {error !== null && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-col gap-1">
          <button
            type="button"
            disabled={pending}
            onClick={() => moveTo(null)}
            className={`rounded-control flex items-center justify-between px-3 py-2 text-left text-sm transition ${
              deck?.folderId === null
                ? "bg-accent text-accent-foreground font-medium"
                : "hover:bg-surface"
            }`}
          >
            <span>Unfiled (no folder)</span>
            {deck?.folderId === null && <span aria-hidden="true">✓</span>}
          </button>
          {folders.map((folder) => {
            const selected = deck?.folderId === folder.id;
            return (
              <button
                key={folder.id}
                type="button"
                disabled={pending}
                onClick={() => moveTo(folder.id)}
                className={`rounded-control flex items-center justify-between px-3 py-2 text-left text-sm transition ${
                  selected ? "bg-accent text-accent-foreground font-medium" : "hover:bg-surface"
                }`}
              >
                <span className="truncate">{folder.name}</span>
                {selected && <span aria-hidden="true">✓</span>}
              </button>
            );
          })}
        </div>
        {folders.length === 0 && (
          <p className="text-muted text-xs">
            No folders yet. Use &quot;Manage folders&quot; to create one first.
          </p>
        )}
      </div>
    </Dialog>
  );
}

type EditTagsDialogProps = Readonly<{
  deck: DeckSummary | null;
  suggestedTags: readonly string[];
  onClose: () => void;
  onChanged: () => void;
}>;

export function EditTagsDialog(props: EditTagsDialogProps) {
  const { deck, suggestedTags, onClose, onChanged } = props;
  const [draftTags, setDraftTags] = useState<string[]>(() => [...(deck?.tags ?? [])]);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function addTag(raw: string) {
    const next = normalizeDeckTags([...draftTags, raw]);
    setDraftTags(next);
    setInput("");
  }

  function removeTag(target: string) {
    setDraftTags((previous) => previous.filter((tag) => tag !== target));
  }

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (deck === null) return;
    setError(null);
    const finalTags = input.trim() === "" ? draftTags : normalizeDeckTags([...draftTags, input]);
    startTransition(async () => {
      const result = await organizeDeckAction({ deckId: deck.id, tags: finalTags });
      if (!result.ok) {
        setError(actionErrorMessage(result.error));
        return;
      }
      onChanged();
      onClose();
    });
  }

  const unusedSuggestions = suggestedTags.filter(
    (suggestion) => !draftTags.some((tag) => tag.toLowerCase() === suggestion.toLowerCase()),
  );

  return (
    <Dialog
      open={deck !== null}
      onClose={onClose}
      title={deck === null ? "Edit tags" : `Tags for "${deck.name}"`}
      size="sm"
      showCloseButton
    >
      <form onSubmit={handleSave} className="flex flex-col gap-3">
        {error !== null && <Alert tone="error">{error}</Alert>}

        <div className="flex gap-2">
          <Input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Add a tag (e.g. Playgroup, Budget)"
            aria-label="New tag"
            maxLength={MAX_DECK_ORGANIZATION_TAG_LENGTH}
            controlSize="sm"
            className="min-w-0 flex-1"
            disabled={pending || draftTags.length >= MAX_DECK_ORGANIZATION_TAGS}
            onKeyDown={(event) => {
              if (event.key === "Enter" && input.trim() !== "") {
                event.preventDefault();
                addTag(input);
              }
            }}
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={
              pending || input.trim() === "" || draftTags.length >= MAX_DECK_ORGANIZATION_TAGS
            }
            onClick={() => addTag(input)}
          >
            Add
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {draftTags.length === 0 ? (
            <span className="text-muted text-xs">No tags yet.</span>
          ) : (
            draftTags.map((tag) => (
              <span
                key={tag}
                className="bg-surface inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs"
              >
                <span>#{tag}</span>
                <button
                  type="button"
                  aria-label={`Remove tag ${tag}`}
                  onClick={() => removeTag(tag)}
                  className="text-muted hover:text-foreground leading-none"
                >
                  ×
                </button>
              </span>
            ))
          )}
        </div>

        {unusedSuggestions.length > 0 && draftTags.length < MAX_DECK_ORGANIZATION_TAGS && (
          <div className="flex flex-col gap-1">
            <span className="text-muted text-xs">Existing tags</span>
            <div className="flex flex-wrap gap-1">
              {unusedSuggestions.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => addTag(tag)}
                  className="border-line text-muted hover:bg-surface rounded-full border px-2 py-0.5 text-xs"
                >
                  + {tag}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={pending}>
            Save tags
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

type DeleteDeckDialogProps = Readonly<{
  deck: DeckSummary | null;
  onClose: () => void;
  onChanged: () => void;
}>;

export function DeleteDeckDialog(props: DeleteDeckDialogProps) {
  const { deck, onClose, onChanged } = props;
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleConfirm() {
    if (deck === null) return;
    setError(null);
    startTransition(async () => {
      const result = await deleteDeckFromListAction({ deckId: deck.id });
      if (!result.ok) {
        setError(actionErrorMessage(result.error));
        return;
      }
      onChanged();
      onClose();
    });
  }

  return (
    <Dialog open={deck !== null} onClose={onClose} title="Delete deck?" size="sm" showCloseButton>
      <div className="flex flex-col gap-3">
        {error !== null && <Alert tone="error">{error}</Alert>}
        <p className="text-sm">
          Delete <strong>{deck?.name}</strong>? Your cards stay in your collection, but the deck
          list, notes, and snapshots will be permanently removed.
        </p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            size="sm"
            onClick={handleConfirm}
            disabled={pending}
          >
            Delete deck
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
