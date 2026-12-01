import { type Brand, type Result, type UserId, err, ok } from "@/shared/kernel";
import type { FolderNameInvalid } from "./errors";

// Deck organization vocabulary: folders, deck tags, pinning, and archiving (design doc 75).

export type DeckFolderId = Brand<number, "DeckFolderId">;
export const DeckFolderId = {
  of(raw: number): DeckFolderId {
    if (!Number.isSafeInteger(raw) || raw <= 0) {
      throw new RangeError(`not a deck folder id: ${raw}`);
    }
    return raw as DeckFolderId;
  },
};

export type DeckFolder = Readonly<{
  id: DeckFolderId;
  ownerId: UserId;
  name: string;
}>;

export type DeckOrganization = Readonly<{
  folderId: DeckFolderId | null;
  tags: readonly string[];
  pinned: boolean;
  archived: boolean;
}>;

export const MAX_FOLDERS = 30;
export const MAX_FOLDER_NAME_LENGTH = 40;
export const MAX_DECK_ORGANIZATION_TAGS = 10;
export const MAX_DECK_ORGANIZATION_TAG_LENGTH = 30;

/** A folder name is 1–40 trimmed characters (design doc 75, invariant 1). */
export function checkFolderName(raw: string): Result<string, FolderNameInvalid> {
  const name = raw.replace(/\s+/g, " ").trim();
  if (name.length === 0 || name.length > MAX_FOLDER_NAME_LENGTH) {
    return err({ kind: "FolderNameInvalid", maximum: MAX_FOLDER_NAME_LENGTH });
  }
  return ok(name);
}

/**
 * Normalizes deck organization tags: collapses internal whitespace, trims, drops empties,
 * slices each tag to `MAX_DECK_ORGANIZATION_TAG_LENGTH`, deduplicates case-insensitively
 * (keeping first-seen casing), and caps at `MAX_DECK_ORGANIZATION_TAGS` (design doc 75, invariant 6).
 */
export function normalizeDeckTags(rawTags: readonly string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const raw of rawTags) {
    const cleaned = raw
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_DECK_ORGANIZATION_TAG_LENGTH)
      .trim();
    if (cleaned.length === 0) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(cleaned);
    if (normalized.length >= MAX_DECK_ORGANIZATION_TAGS) break;
  }
  return normalized;
}
