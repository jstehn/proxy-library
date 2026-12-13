import { describe, expect, it } from "vitest";
import { testActor } from "@/modules/accounts/testing/actors";
import type { DbExecutor } from "@/shared/db";
import { UserId } from "@/shared/kernel";
import { playerProfile } from "./profile";

function fakeProfileDb(options: {
  statsVisibility: "everyone" | "friends" | "nobody";
  statsRow?: {
    total_cards: number;
    distinct_cards: number;
    packs_opened: number;
    shared_decks: number;
    spent_cents: number;
    self_funded_cents: number;
  };
}) {
  let callIndex = 0;
  const db = {
    execute: async () => {
      callIndex += 1;
      if (callIndex === 1) {
        return {
          rows: [
            {
              user_id: "target-id",
              username: "sam",
              display_name: "Sam",
              joined_at: new Date("2026-01-10T00:00:00.000Z"),
              bio: "Draft enthusiast",
              favorite_colors: ["U", "R"],
              favorite_formats: ["commander"],
              showcase_deck_id: null,
              showcase_printing_ids: [],
              stats_visibility: options.statsVisibility,
              wishlist_visibility: "nobody",
              wishlist_is_shared: false,
              requester_id: null,
              friendship_status: null,
            },
          ],
        };
      }
      if (callIndex === 2) {
        return { rows: [] }; // sharedDecks
      }
      if (callIndex === 3 && options.statsRow) {
        return { rows: [options.statsRow] };
      }
      return { rows: [] };
    },
  } as unknown as DbExecutor;
  return { db, getCallCount: () => callIndex };
}

describe("playerProfile stats", () => {
  it("includes totalSpentCents and selfFundedCents when stats are visible", async () => {
    const { db, getCallCount } = fakeProfileDb({
      statsVisibility: "everyone",
      statsRow: {
        total_cards: 120,
        distinct_cards: 85,
        packs_opened: 14,
        shared_decks: 2,
        spent_cents: 4500,
        self_funded_cents: 1500,
      },
    });

    const profile = await playerProfile(db, testActor({ userId: UserId.of("viewer-id") }), "sam");
    expect(profile?.stats).toEqual({
      totalCards: 120,
      distinctCards: 85,
      packsOpened: 14,
      sharedDecks: 2,
      totalSpentCents: 4500,
      selfFundedCents: 1500,
    });
    expect(getCallCount()).toBe(3);
  });

  it("omits stats and skips the stats query when stats are hidden from the viewer", async () => {
    const { db, getCallCount } = fakeProfileDb({
      statsVisibility: "nobody",
    });

    const profile = await playerProfile(db, testActor({ userId: UserId.of("viewer-id") }), "sam");
    expect(profile?.stats).toBeNull();
    expect(getCallCount()).toBe(2);
  });
});
