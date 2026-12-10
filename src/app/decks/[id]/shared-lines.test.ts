import { describe, expect, it } from "vitest";
import type { DeckLine } from "@/modules/decks";
import { sanitizeSharedLines } from "./shared-lines";

describe("sanitizeSharedLines", () => {
  it("strips owner collection counts, private deck references, and notes", () => {
    const line = {
      oracleId: "o1",
      printingId: "p1",
      name: "Sol Ring",
      board: "main",
      quantity: 1,
      owned: 4,
      ownedReal: 2,
      free: 1,
      otherDecks: [{ deckId: 99, name: "Secret Brew", quantity: 1, available: 1 }],
      note: "Borrow from binder before Friday",
    } as unknown as DeckLine;

    const [sanitized] = sanitizeSharedLines([line]);
    expect(sanitized.name).toBe("Sol Ring");
    expect(sanitized.quantity).toBe(1);
    expect(sanitized.owned).toBe(0);
    expect(sanitized.ownedReal).toBe(0);
    expect(sanitized.free).toBe(0);
    expect(sanitized.otherDecks).toEqual([]);
    expect(sanitized.note).toBeNull();
  });
});
