// Folders, deck tags, pinning, and archiving (design doc 75). Every use case works only on the
// actor's own decks and folders: someone else's deck or folder is reported as not found.
import type { Actor } from "@/modules/accounts";
import { type Result, err, ok } from "@/shared/kernel";
import type { DeckId } from "../domain/deck";
import type {
  DeckNotFound,
  FolderNameInvalid,
  FolderNameTaken,
  FolderNotFound,
  TooManyFolders,
} from "../domain/errors";
import {
  MAX_FOLDERS,
  checkFolderName,
  normalizeDeckTags,
  type DeckFolderId,
} from "../domain/folders";
import type { DeckOrganizationDependencies } from "./ports";

export type CreateFolderError = FolderNameInvalid | FolderNameTaken | TooManyFolders;
export type RenameFolderError = FolderNotFound | FolderNameInvalid | FolderNameTaken;
export type OrganizeDeckError = DeckNotFound | FolderNotFound;

export type OrganizeDeckInput = Readonly<{
  deckId: DeckId;
  /** Folder to move the deck into, null to unfile, or omitted to leave unchanged. */
  folderId?: DeckFolderId | null;
  /** Replacement deck tags (normalized), or omitted to leave unchanged. */
  tags?: readonly string[];
  pinned?: boolean;
  archived?: boolean;
}>;

export function makeDeckOrganization(dependencies: DeckOrganizationDependencies) {
  const { unitOfWork, clock } = dependencies;

  async function createFolder(
    actor: Actor,
    input: Readonly<{ name: string }>,
  ): Promise<Result<DeckFolderId, CreateFolderError>> {
    const checkedName = checkFolderName(input.name);
    if (!checkedName.ok) return checkedName;
    return unitOfWork.run<DeckFolderId, CreateFolderError>(async ({ deckFolders }) => {
      if ((await deckFolders.countFor(actor.userId)) >= MAX_FOLDERS) {
        return err({ kind: "TooManyFolders", maximum: MAX_FOLDERS });
      }
      if (await deckFolders.nameExists(actor.userId, checkedName.value)) {
        return err({ kind: "FolderNameTaken", name: checkedName.value });
      }
      return ok(
        await deckFolders.create({
          ownerId: actor.userId,
          name: checkedName.value,
          at: clock.now(),
        }),
      );
    });
  }

  async function renameFolder(
    actor: Actor,
    input: Readonly<{ folderId: DeckFolderId; name: string }>,
  ): Promise<Result<void, RenameFolderError>> {
    const checkedName = checkFolderName(input.name);
    if (!checkedName.ok) return checkedName;
    return unitOfWork.run<void, RenameFolderError>(async ({ deckFolders }) => {
      const existing = await deckFolders.findOwned(input.folderId, actor.userId);
      if (existing === null) return err({ kind: "FolderNotFound" });
      if (await deckFolders.nameExists(actor.userId, checkedName.value, input.folderId)) {
        return err({ kind: "FolderNameTaken", name: checkedName.value });
      }
      await deckFolders.rename(input.folderId, checkedName.value);
      return ok();
    });
  }

  async function deleteFolder(
    actor: Actor,
    folderId: DeckFolderId,
  ): Promise<Result<void, FolderNotFound>> {
    return unitOfWork.run<void, FolderNotFound>(async ({ deckFolders }) => {
      const existing = await deckFolders.findOwned(folderId, actor.userId);
      if (existing === null) return err({ kind: "FolderNotFound" });
      await deckFolders.delete(folderId);
      return ok();
    });
  }

  async function organizeDeck(
    actor: Actor,
    input: OrganizeDeckInput,
  ): Promise<Result<void, OrganizeDeckError>> {
    return unitOfWork.run<void, OrganizeDeckError>(async ({ decks, deckFolders }) => {
      const current = await decks.lockOrganization(input.deckId, actor.userId);
      if (current === null) return err({ kind: "DeckNotFound" });

      let nextFolderId = current.folderId;
      if (input.folderId !== undefined) {
        if (input.folderId !== null) {
          const folder = await deckFolders.findOwned(input.folderId, actor.userId);
          if (folder === null) return err({ kind: "FolderNotFound" });
        }
        nextFolderId = input.folderId;
      }

      await decks.saveOrganization(input.deckId, {
        folderId: nextFolderId,
        tags: input.tags !== undefined ? normalizeDeckTags(input.tags) : current.tags,
        pinned: input.pinned ?? current.pinned,
        archived: input.archived ?? current.archived,
      });
      return ok();
    });
  }

  return { createFolder, renameFolder, deleteFolder, organizeDeck };
}

export type DeckOrganizationUseCases = ReturnType<typeof makeDeckOrganization>;
