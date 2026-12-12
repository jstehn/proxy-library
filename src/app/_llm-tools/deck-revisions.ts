// Bounded per-deck revision history for stateless `get_deck(sinceFingerprint)` diffs (doc 80 §3).
import type { Board, DeckLine } from "@/modules/decks";

export type DeckRevisionLine = Readonly<{
  key: string;
  name: string;
  board: Board;
  quantity: number;
  metaHash: string;
}>;

export type DeckRevisionSnapshot = Readonly<{
  fingerprint: string;
  lines: ReadonlyMap<string, DeckRevisionLine>;
}>;

export type DeckRevisionDiff = Readonly<{
  sinceFingerprint: string;
  fingerprint: string;
  added: readonly string[];
  removed: readonly string[];
  changed: readonly string[];
  metadataUpdated: number;
}>;

const MAX_DECKS = 200;
const MAX_REVISIONS_PER_DECK = 15;

function lineKey(board: Board, oracleId: string): string {
  return `${board}:${oracleId}`;
}

function metaHashFor(line: DeckLine): string {
  const tags = (line.tags ?? []).join(",");
  return `${line.heading ?? ""}|${line.note ?? ""}|${tags}|${line.role ?? ""}|${line.pinned ? "1" : "0"}`;
}

/** Build a compact, comparable snapshot from a deck's lines. */
export function snapshotDeckLines(
  fingerprint: string,
  lines: readonly DeckLine[],
): DeckRevisionSnapshot {
  const map = new Map<string, DeckRevisionLine>();
  for (const line of lines) {
    const key = lineKey(line.board, line.oracleId);
    map.set(key, {
      key,
      name: line.name,
      board: line.board,
      quantity: line.quantity,
      metaHash: metaHashFor(line),
    });
  }
  return { fingerprint, lines: map };
}

/** Compute a token-light diff between an earlier snapshot and the current deck lines. */
export function diffDeckRevisions(
  previous: DeckRevisionSnapshot,
  current: DeckRevisionSnapshot,
): DeckRevisionDiff {
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  let metadataUpdated = 0;

  for (const [key, now] of current.lines) {
    const before = previous.lines.get(key);
    if (before === undefined) {
      added.push(`${now.name} (+${now.quantity}, ${now.board})`);
      continue;
    }
    if (before.quantity !== now.quantity) {
      changed.push(`${now.name} (${before.quantity} -> ${now.quantity}, ${now.board})`);
    } else if (before.metaHash !== now.metaHash) {
      metadataUpdated += 1;
    }
  }

  for (const [key, before] of previous.lines) {
    if (!current.lines.has(key)) {
      removed.push(`${before.name} (-${before.quantity}, ${before.board})`);
    }
  }

  added.sort();
  removed.sort();
  changed.sort();

  return {
    sinceFingerprint: previous.fingerprint,
    fingerprint: current.fingerprint,
    added,
    removed,
    changed,
    metadataUpdated,
  };
}

export type DeckRevisionStore = Readonly<{
  record(userId: string, deckId: number, fingerprint: string, lines: readonly DeckLine[]): void;
  get(userId: string, deckId: number, fingerprint: string): DeckRevisionSnapshot | undefined;
  clear(): void;
}>;

/** Create an in-memory bounded LRU store of recent deck fingerprints per (userId, deckId). */
export function createDeckRevisionStore(): DeckRevisionStore {
  const byDeck = new Map<string, Map<string, DeckRevisionSnapshot>>();

  function deckKey(userId: string, deckId: number): string {
    return `${userId}:${deckId}`;
  }

  return {
    record(userId, deckId, fingerprint, lines) {
      const key = deckKey(userId, deckId);
      let revisions = byDeck.get(key);
      if (revisions === undefined) {
        if (byDeck.size >= MAX_DECKS) {
          const oldest = byDeck.keys().next().value;
          if (oldest !== undefined) byDeck.delete(oldest);
        }
        revisions = new Map();
        byDeck.set(key, revisions);
      } else {
        // Touch for LRU order.
        byDeck.delete(key);
        byDeck.set(key, revisions);
      }
      if (revisions.has(fingerprint)) {
        revisions.delete(fingerprint);
      } else if (revisions.size >= MAX_REVISIONS_PER_DECK) {
        const oldestFp = revisions.keys().next().value;
        if (oldestFp !== undefined) revisions.delete(oldestFp);
      }
      revisions.set(fingerprint, snapshotDeckLines(fingerprint, lines));
    },
    get(userId, deckId, fingerprint) {
      return byDeck.get(deckKey(userId, deckId))?.get(fingerprint);
    },
    clear() {
      byDeck.clear();
    },
  };
}

const globalForRevisions = globalThis as { __proxyLibraryDeckRevisions?: DeckRevisionStore };

/** Process-wide revision store shared across stateless MCP calls. */
export const deckRevisionStore: DeckRevisionStore =
  globalForRevisions.__proxyLibraryDeckRevisions ??
  (globalForRevisions.__proxyLibraryDeckRevisions = createDeckRevisionStore());
