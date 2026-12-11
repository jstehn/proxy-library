import { describe, expect, it, vi } from "vitest";
import type { DbExecutor } from "@/shared/db";
import { featuredArt } from "./store";

describe("featuredArt", () => {
  it("caches per set code for the same price day and resets when the price day changes", async () => {
    let currentDay = "2026-12-10";
    let queryCount = 0;
    const execute = vi.fn().mockImplementation(async () => {
      // Distinguish the newestPriceDay query from the featured-art query by alternating behavior:
      // we inspect the SQL chunks via JSON to be deterministic regardless of cache hits.
      const arg = execute.mock.calls[execute.mock.calls.length - 1]?.[0];
      const text = JSON.stringify(arg);
      if (text.includes("as day")) {
        return { rows: [{ day: currentDay }] };
      }
      queryCount += 1;
      return {
        rows:
          currentDay === "2026-12-10"
            ? [{ set_code: "FDN", printing_id: "FDN-1", artist: "Artist A" }]
            : [{ set_code: "FDN", printing_id: "FDN-2", artist: "Artist B" }],
      };
    });
    const db = { execute } as unknown as DbExecutor;

    // First call: queries DB for FDN and EMPTY (which has no featured art)
    const first = await featuredArt(db, ["FDN", "EMPTY"]);
    expect(queryCount).toBe(1);
    expect(first.get("FDN")).toEqual({ printingId: "FDN-1", artist: "Artist A" });
    expect(first.has("EMPTY")).toBe(false);

    // Second call on same day: hits cache for both FDN and EMPTY, no featured-art SQL query
    const second = await featuredArt(db, ["FDN", "EMPTY"]);
    expect(queryCount).toBe(1);
    expect(second.get("FDN")).toEqual({ printingId: "FDN-1", artist: "Artist A" });

    // Price day advances: cache resets and re-queries
    currentDay = "2026-12-11";
    const third = await featuredArt(db, ["FDN"]);
    expect(queryCount).toBe(2);
    expect(third.get("FDN")).toEqual({ printingId: "FDN-2", artist: "Artist B" });
  });
});
