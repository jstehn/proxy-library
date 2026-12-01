import { describe, expect, it } from "vitest";
import {
  DeckFolderId,
  MAX_DECK_ORGANIZATION_TAGS,
  MAX_DECK_ORGANIZATION_TAG_LENGTH,
  MAX_FOLDER_NAME_LENGTH,
  checkFolderName,
  normalizeDeckTags,
} from "./folders";

describe("DeckFolderId", () => {
  it("accepts positive safe integers and rejects invalid values", () => {
    expect(DeckFolderId.of(1)).toBe(1);
    expect(() => DeckFolderId.of(0)).toThrow(RangeError);
    expect(() => DeckFolderId.of(-3)).toThrow(RangeError);
    expect(() => DeckFolderId.of(1.5)).toThrow(RangeError);
  });
});

describe("checkFolderName", () => {
  it("trims and collapses whitespace", () => {
    expect(checkFolderName("  Friday   Night  ")).toEqual({ ok: true, value: "Friday Night" });
  });

  it("rejects empty and overlong names", () => {
    expect(checkFolderName("   ")).toEqual({
      ok: false,
      error: { kind: "FolderNameInvalid", maximum: MAX_FOLDER_NAME_LENGTH },
    });
    expect(checkFolderName("a".repeat(MAX_FOLDER_NAME_LENGTH + 1))).toEqual({
      ok: false,
      error: { kind: "FolderNameInvalid", maximum: MAX_FOLDER_NAME_LENGTH },
    });
  });
});

describe("normalizeDeckTags", () => {
  it("trims, drops empties, and deduplicates case-insensitively", () => {
    expect(
      normalizeDeckTags([" Playgroup ", "", "playgroup", "Budget", "  In  Progress "]),
    ).toEqual(["Playgroup", "Budget", "In Progress"]);
  });

  it("caps tag length and count", () => {
    const longTag = "x".repeat(MAX_DECK_ORGANIZATION_TAG_LENGTH + 10);
    const many = Array.from(
      { length: MAX_DECK_ORGANIZATION_TAGS + 5 },
      (_, index) => `tag-${index}`,
    );
    expect(normalizeDeckTags([longTag])).toEqual(["x".repeat(MAX_DECK_ORGANIZATION_TAG_LENGTH)]);
    expect(normalizeDeckTags(many)).toHaveLength(MAX_DECK_ORGANIZATION_TAGS);
  });
});
