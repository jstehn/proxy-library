import { describe, expect, it } from "vitest";
import { testActor } from "@/modules/accounts/testing/actors";
import type { DbExecutor } from "@/shared/db";
import { UserId } from "@/shared/kernel";
import { forPlayer } from "./feed";
import { mapFeedRows, type FeedRow } from "./map-feed-row";

const TIMESTAMP = new Date("2026-05-01T12:00:00.000Z");

describe("mapFeedRows", () => {
  it("maps every supported activity kind and skips unknown kinds", () => {
    const rows: FeedRow[] = [
      {
        id: 1,
        kind: "pull",
        occurred_at: TIMESTAMP,
        actor: "Alice",
        actor_username: "alice",
        is_own: true,
        other: null,
        payload: {
          itemId: 9,
          itemName: "Play Booster",
          cards: [
            {
              printingId: "p1",
              name: "Black Lotus",
              finish: "foil",
              rarity: "mythic",
              priceCents: 9999,
            },
          ],
        },
      },
      {
        id: 2,
        kind: "purchase",
        occurred_at: TIMESTAMP,
        actor: "Alice",
        actor_username: "alice",
        is_own: false,
        other: null,
        payload: { productName: "Commander Deck", quantity: 2 },
      },
      {
        id: 3,
        kind: "trade",
        occurred_at: TIMESTAMP,
        actor: "Bob",
        actor_username: "bob",
        is_own: false,
        other: null,
        payload: { otherId: "alice", cardsMoved: 3, moneyChanged: true },
      },
      {
        id: 4,
        kind: "draft",
        occurred_at: TIMESTAMP,
        actor: "Alice",
        actor_username: "alice",
        is_own: true,
        other: null,
        payload: { setName: "Foundations", players: 8 },
      },
      {
        id: 5,
        kind: "deckShared",
        occurred_at: TIMESTAMP,
        actor: "Alice",
        actor_username: "alice",
        is_own: true,
        other: null,
        payload: { deckId: 12, deckName: "Burn", format: "standard" },
      },
      {
        id: 6,
        kind: "deckComment",
        occurred_at: TIMESTAMP,
        actor: "Alice",
        actor_username: "alice",
        is_own: true,
        other: "Bob",
        payload: { deckId: 12, deckName: "Burn" },
      },
      {
        id: 7,
        kind: "unknownKind",
        occurred_at: TIMESTAMP,
        actor: "Alice",
        actor_username: "alice",
        is_own: false,
        other: null,
        payload: {},
      },
    ];

    const items = mapFeedRows(rows);
    expect(items).toHaveLength(6);
    expect(items[0]).toMatchObject({ kind: "pull", isOwn: true, itemId: 9 });
    expect(items[1]).toMatchObject({ kind: "purchase", quantity: 2 });
    expect(items[2]).toMatchObject({
      kind: "trade",
      other: "someone",
      cardsMoved: 3,
      moneyChanged: true,
    });
    expect(items[3]).toMatchObject({ kind: "draft", setName: "Foundations", players: 8 });
    expect(items[4]).toMatchObject({ kind: "deckShared", deckId: 12, format: "standard" });
    expect(items[5]).toMatchObject({ kind: "deckComment", other: "Bob", deckId: 12 });
  });
});

describe("forPlayer", () => {
  it("queries activity_events and maps rows for the target player", async () => {
    const returnedRows: FeedRow[] = [
      {
        id: 10,
        kind: "trade",
        occurred_at: TIMESTAMP,
        actor: "Bob",
        actor_username: "bob",
        is_own: false,
        other: "Alice",
        payload: { otherId: "alice-id", cardsMoved: 2, moneyChanged: false },
      },
    ];
    let executeCount = 0;
    const db = {
      execute: async () => {
        executeCount += 1;
        return { rows: returnedRows };
      },
    } as unknown as DbExecutor;

    const items = await forPlayer(
      db,
      testActor({ userId: UserId.of("viewer-id") }),
      "alice-id",
      15,
    );
    expect(executeCount).toBe(1);
    expect(items).toEqual([
      {
        id: 10,
        kind: "trade",
        at: TIMESTAMP.toISOString(),
        actor: "Bob",
        actorUsername: "bob",
        other: "Alice",
        cardsMoved: 2,
        moneyChanged: false,
      },
    ]);
  });
});
