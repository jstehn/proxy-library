import type { FeedCard, FeedItem } from "./feed";

export type FeedRow = Readonly<{
  id: number;
  kind: string;
  occurred_at: Date;
  actor: string;
  actor_username: string;
  is_own: boolean;
  other: string | null;
  payload: Record<string, unknown>;
}>;

/** Maps raw `activity_events` query rows into typed `FeedItem` view models, skipping unknown kinds. */
export function mapFeedRows(rows: readonly FeedRow[]): FeedItem[] {
  return rows.flatMap((row): FeedItem[] => {
    const base = {
      id: Number(row.id),
      at: new Date(row.occurred_at).toISOString(),
      actor: row.actor,
      actorUsername: row.actor_username,
    };
    const payload = row.payload;
    // Written by this module's recorder, so these shapes are known.
    switch (row.kind) {
      case "pull": {
        const rawItemId = Number(payload.itemId);
        return [
          {
            ...base,
            kind: "pull",
            isOwn: row.is_own,
            ...(Number.isSafeInteger(rawItemId) && rawItemId > 0 ? { itemId: rawItemId } : {}),
            itemName: String(payload.itemName),
            cards: payload.cards as FeedCard[],
          },
        ];
      }
      case "purchase":
        return [
          {
            ...base,
            kind: "purchase",
            productName: String(payload.productName),
            quantity: Number(payload.quantity),
          },
        ];
      case "trade":
        return [
          {
            ...base,
            kind: "trade",
            other: row.other ?? "someone",
            cardsMoved: Number(payload.cardsMoved),
            moneyChanged: payload.moneyChanged === true,
          },
        ];
      case "draft":
        return [
          {
            ...base,
            kind: "draft",
            setName: String(payload.setName),
            players: Number(payload.players),
          },
        ];
      case "deckShared":
        return [
          {
            ...base,
            kind: "deckShared",
            deckId: Number(payload.deckId),
            deckName: String(payload.deckName),
            format: String(payload.format),
          },
        ];
      case "deckComment":
        return [
          {
            ...base,
            kind: "deckComment",
            other: row.other ?? "someone",
            deckId: Number(payload.deckId),
            deckName: String(payload.deckName),
          },
        ];
      default:
        return [];
    }
  });
}
