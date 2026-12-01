"use client";
import { useState, useTransition } from "react";
import type { DeckFolderSummary } from "@/modules/decks";
import { MAX_FOLDER_NAME_LENGTH } from "@/modules/decks/client";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Input } from "@/ui/field";
import { Alert } from "@/ui/form";
import {
  createFolderAction,
  deleteFolderAction,
  renameFolderAction,
} from "../organization-actions";
import { actionErrorMessage } from "./filter-decks";

type ManageFoldersDialogProps = Readonly<{
  open: boolean;
  onClose: () => void;
  folders: readonly DeckFolderSummary[];
  countsByFolderId: ReadonlyMap<number, number>;
  onChanged: () => void;
}>;

export function ManageFoldersDialog(props: ManageFoldersDialogProps) {
  const { open, onClose, folders, countsByFolderId, onChanged } = props;
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const trimmed = newName.trim();
    if (trimmed === "") return;
    startTransition(async () => {
      const result = await createFolderAction({ name: trimmed });
      if (!result.ok) {
        setError(actionErrorMessage(result.error));
        return;
      }
      setNewName("");
      onChanged();
    });
  }

  function handleRename(folderId: number) {
    setError(null);
    const trimmed = editingName.trim();
    if (trimmed === "") return;
    startTransition(async () => {
      const result = await renameFolderAction({ folderId, name: trimmed });
      if (!result.ok) {
        setError(actionErrorMessage(result.error));
        return;
      }
      setEditingId(null);
      setEditingName("");
      onChanged();
    });
  }

  function handleDelete(folderId: number) {
    setError(null);
    startTransition(async () => {
      const result = await deleteFolderAction({ folderId });
      if (!result.ok) {
        setError(actionErrorMessage(result.error));
        return;
      }
      if (editingId === folderId) setEditingId(null);
      onChanged();
    });
  }

  return (
    <Dialog open={open} onClose={onClose} title="Manage folders" size="sm" showCloseButton>
      <div className="flex flex-col gap-3">
        {error !== null && <Alert tone="error">{error}</Alert>}

        <form onSubmit={handleCreate} className="flex gap-2">
          <Input
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            placeholder="New folder name"
            aria-label="New folder name"
            maxLength={MAX_FOLDER_NAME_LENGTH}
            controlSize="sm"
            className="min-w-0 flex-1"
            disabled={pending}
          />
          <Button type="submit" size="sm" disabled={pending || newName.trim() === ""}>
            Add
          </Button>
        </form>

        {folders.length === 0 ? (
          <p className="text-muted text-sm">
            No folders yet. Create one to group decks by playgroup, format, or build status.
          </p>
        ) : (
          <ul className="divide-border-subtle border-border-subtle rounded-control divide-y border">
            {folders.map((folder) => {
              const count = countsByFolderId.get(folder.id) ?? 0;
              const isEditing = editingId === folder.id;
              return (
                <li key={folder.id} className="flex items-center gap-2 px-2.5 py-2 text-sm">
                  {isEditing ? (
                    <>
                      <Input
                        value={editingName}
                        onChange={(event) => setEditingName(event.target.value)}
                        aria-label="Rename folder"
                        maxLength={MAX_FOLDER_NAME_LENGTH}
                        controlSize="sm"
                        className="min-w-0 flex-1"
                        disabled={pending}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            handleRename(folder.id);
                          } else if (event.key === "Escape") {
                            setEditingId(null);
                          }
                        }}
                      />
                      <Button
                        type="button"
                        size="xs"
                        disabled={pending || editingName.trim() === ""}
                        onClick={() => handleRename(folder.id)}
                      >
                        Save
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="xs"
                        disabled={pending}
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <>
                      <span className="min-w-0 flex-1 truncate font-medium">{folder.name}</span>
                      <span className="text-muted text-xs">
                        {count} {count === 1 ? "deck" : "decks"}
                      </span>
                      <Button
                        type="button"
                        variant="quiet"
                        size="mini"
                        disabled={pending}
                        onClick={() => {
                          setEditingId(folder.id);
                          setEditingName(folder.name);
                          setError(null);
                        }}
                      >
                        Rename
                      </Button>
                      <Button
                        type="button"
                        variant="quiet"
                        size="mini"
                        className="text-danger-text"
                        disabled={pending}
                        onClick={() => handleDelete(folder.id)}
                      >
                        Delete
                      </Button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-muted text-xs">
          Deleting a folder keeps its decks and moves them back to Unfiled.
        </p>
      </div>
    </Dialog>
  );
}
