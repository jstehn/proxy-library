import { beforeEach, describe, expect, it } from "vitest";
import { testActor } from "@/modules/accounts/testing/actors";
import { fixedClock, inMemoryUnitOfWork } from "@/shared/kernel/testing";
import { MAX_FOLDERS } from "../domain/folders";
import { inMemoryDeckFolderRepository, inMemoryDeckRepository } from "../testing/fakes";
import { makeDeckOrganization, type DeckOrganizationUseCases } from "./deck-organization";

const JACK = testActor({ name: "jack" });
const SAM = testActor({ name: "sam" });

describe("deck organization use cases", () => {
  let decks: ReturnType<typeof inMemoryDeckRepository>;
  let deckFolders: ReturnType<typeof inMemoryDeckFolderRepository>;
  let organize: DeckOrganizationUseCases;

  beforeEach(() => {
    decks = inMemoryDeckRepository();
    deckFolders = inMemoryDeckFolderRepository((folderId) => decks.unfileFolder(folderId));
    organize = makeDeckOrganization({
      unitOfWork: inMemoryUnitOfWork({ decks, deckFolders }),
      clock: fixedClock(new Date("2026-11-30T12:00:00Z")),
    });
  });

  it("creates, renames, and deletes folders with uniqueness and ownership checks", async () => {
    const created = await organize.createFolder(JACK, { name: "  Friday Night  " });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    // Case-insensitive duplicate for same owner is rejected.
    expect(await organize.createFolder(JACK, { name: "friday night" })).toEqual({
      ok: false,
      error: { kind: "FolderNameTaken", name: "friday night" },
    });

    // Another player may reuse the same name.
    const samsFolder = await organize.createFolder(SAM, { name: "Friday Night" });
    expect(samsFolder.ok).toBe(true);

    // Rename enforces ownership and uniqueness.
    expect(await organize.renameFolder(SAM, { folderId: created.value, name: "Stolen" })).toEqual({
      ok: false,
      error: { kind: "FolderNotFound" },
    });
    expect(
      await organize.renameFolder(JACK, { folderId: created.value, name: "Playgroup" }),
    ).toEqual({ ok: true, value: undefined });

    // Deleting a folder unfiles its decks without deleting them.
    const deckId = await decks.create({
      ownerId: JACK.userId,
      name: "Beza",
      format: "commander",
      at: new Date("2026-11-30T12:00:00Z"),
    });
    expect(await organize.organizeDeck(JACK, { deckId, folderId: created.value })).toEqual({
      ok: true,
      value: undefined,
    });
    expect(decks.getOrganization(deckId)?.folderId).toBe(created.value);

    expect(await organize.deleteFolder(JACK, created.value)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(decks.get(deckId)).toBeDefined();
    expect(decks.getOrganization(deckId)?.folderId).toBeNull();
  });

  it("enforces the per-player folder cap", async () => {
    for (let index = 0; index < MAX_FOLDERS; index++) {
      const result = await organize.createFolder(JACK, { name: `Folder ${index + 1}` });
      expect(result.ok).toBe(true);
    }
    expect(await organize.createFolder(JACK, { name: "One too many" })).toEqual({
      ok: false,
      error: { kind: "TooManyFolders", maximum: MAX_FOLDERS },
    });
  });

  it("updates folder, normalized tags, pinned, and archived independently", async () => {
    const deckId = await decks.create({
      ownerId: JACK.userId,
      name: "Urza",
      format: "commander",
      at: new Date("2026-11-30T12:00:00Z"),
    });
    const jacksFolder = await organize.createFolder(JACK, { name: "High Power" });
    const samsFolder = await organize.createFolder(SAM, { name: "Sam's Folder" });
    if (!jacksFolder.ok || !samsFolder.ok) throw new Error("expected folders");

    // Cannot move a deck into someone else's folder.
    expect(await organize.organizeDeck(JACK, { deckId, folderId: samsFolder.value })).toEqual({
      ok: false,
      error: { kind: "FolderNotFound" },
    });

    // Cannot organize someone else's deck.
    expect(await organize.organizeDeck(SAM, { deckId, pinned: true })).toEqual({
      ok: false,
      error: { kind: "DeckNotFound" },
    });

    expect(
      await organize.organizeDeck(JACK, {
        deckId,
        folderId: jacksFolder.value,
        tags: [" cEDH ", "cedh", "Artifacts"],
        pinned: true,
      }),
    ).toEqual({ ok: true, value: undefined });

    expect(decks.getOrganization(deckId)).toEqual({
      folderId: jacksFolder.value,
      tags: ["cEDH", "Artifacts"],
      pinned: true,
      archived: false,
    });

    // Partial update preserves untouched fields.
    expect(await organize.organizeDeck(JACK, { deckId, archived: true })).toEqual({
      ok: true,
      value: undefined,
    });
    expect(decks.getOrganization(deckId)).toEqual({
      folderId: jacksFolder.value,
      tags: ["cEDH", "Artifacts"],
      pinned: true,
      archived: true,
    });
  });
});
