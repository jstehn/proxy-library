"use server";
import { z } from "zod";
import { DeckFolderId, DeckId } from "@/modules/decks";
import { action } from "@/server/action-instance";
import { err, ok } from "@/shared/kernel";
import { revalidateDeckList } from "./paths";

const PositiveId = z.number().int().positive();

export const createFolderAction = action(
  z.object({ name: z.string() }),
  async ({ actor, capabilities }, input) => {
    const result = await capabilities.deckEdits.createFolder(actor, { name: input.name });
    if (!result.ok) {
      if (result.error.kind === "FolderNameInvalid") {
        return err(`Give the folder a name of 1 to ${result.error.maximum} characters.`);
      }
      if (result.error.kind === "FolderNameTaken") {
        return err(`You already have a folder named "${result.error.name}".`);
      }
      return err(`You already have ${result.error.maximum} folders.`);
    }
    revalidateDeckList();
    return ok({ id: Number(result.value) });
  },
);

export const renameFolderAction = action(
  z.object({ folderId: PositiveId, name: z.string() }),
  async ({ actor, capabilities }, input) => {
    const result = await capabilities.deckEdits.renameFolder(actor, {
      folderId: DeckFolderId.of(input.folderId),
      name: input.name,
    });
    if (!result.ok) {
      if (result.error.kind === "FolderNotFound") return err("That folder no longer exists.");
      if (result.error.kind === "FolderNameInvalid") {
        return err(`Give the folder a name of 1 to ${result.error.maximum} characters.`);
      }
      return err(`You already have a folder named "${result.error.name}".`);
    }
    revalidateDeckList();
    return ok(null);
  },
);

export const deleteFolderAction = action(
  z.object({ folderId: PositiveId }),
  async ({ actor, capabilities }, input) => {
    const result = await capabilities.deckEdits.deleteFolder(
      actor,
      DeckFolderId.of(input.folderId),
    );
    if (!result.ok) return err("That folder no longer exists.");
    revalidateDeckList();
    return ok(null);
  },
);

export const organizeDeckAction = action(
  z.object({
    deckId: PositiveId,
    folderId: PositiveId.nullable().optional(),
    tags: z.array(z.string()).optional(),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
  }),
  async ({ actor, capabilities }, input) => {
    const result = await capabilities.deckEdits.organizeDeck(actor, {
      deckId: DeckId.of(input.deckId),
      ...(input.folderId !== undefined
        ? { folderId: input.folderId === null ? null : DeckFolderId.of(input.folderId) }
        : {}),
      ...(input.tags !== undefined ? { tags: input.tags } : {}),
      ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
      ...(input.archived !== undefined ? { archived: input.archived } : {}),
    });
    if (!result.ok) {
      return err(
        result.error.kind === "FolderNotFound"
          ? "That folder no longer exists."
          : "That deck no longer exists.",
      );
    }
    revalidateDeckList();
    return ok(null);
  },
);

export const duplicateDeckToListAction = action(
  z.object({ deckId: PositiveId }),
  async ({ actor, capabilities }, input) => {
    const result = await capabilities.deckEdits.copyDeck(actor, {
      kind: "deck",
      deckId: DeckId.of(input.deckId),
    });
    if (!result.ok) {
      if (result.error.kind === "DeckNotFound") return err("That deck no longer exists.");
      return err(`You already have ${result.error.maximum} decks.`);
    }
    revalidateDeckList();
    return ok({ id: Number(result.value) });
  },
);

export const deleteDeckFromListAction = action(
  z.object({ deckId: PositiveId }),
  async ({ actor, capabilities }, input) => {
    const result = await capabilities.deckEdits.deleteDeck(actor, DeckId.of(input.deckId));
    if (!result.ok) return err("That deck no longer exists.");
    revalidateDeckList();
    return ok(null);
  },
);
