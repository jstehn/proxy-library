import { describe, expect, it } from "vitest";
import { UserId, seededRng } from "@/shared/kernel";
import { conspiracyTable } from "../testing/conspiracy";
import { sampleLobby, samplePacks, START } from "../testing/samples";
import { addBot, currentPack, startDraft, type Draft } from "./draft";
import { reconstructReplay } from "./replay";
import { applyPick, draftStep, type StepContext } from "./steps";
import { runBots } from "./timers";

const atSeconds = (seconds: number) => new Date(START.getTime() + seconds * 1000);
const alice = UserId.of("alice");

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: { kind: string } }): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.kind}`);
  return result.value;
}

describe("reconstructReplay", () => {
  it("refuses unfinished drafts (lobby or drafting)", () => {
    const lobby = sampleLobby(["alice", "bob"]);
    expect(reconstructReplay(lobby)).toEqual({ ok: false, error: { kind: "DraftNotFinished" } });

    const running = startDraft(lobby, samplePacks(2, 3, 3), atSeconds(10));
    expect(reconstructReplay(running)).toEqual({ ok: false, error: { kind: "DraftNotFinished" } });
  });

  it("reconstructs a multi-seat, multi-pack draft with distinct timestamps and auto-picks", () => {
    const lobby = sampleLobby(["alice", "bob", "carol"]);
    let draft = startDraft(lobby, samplePacks(3, 3, 3), atSeconds(0));
    let elapsedSeconds = 1;

    while (draft.status === "drafting") {
      for (const seat of draft.seats) {
        const pack = currentPack(draft, seat.seatNumber);
        if (pack === null) continue;
        const firstLeft = pack.cards.find((card) => card.pick === null);
        if (firstLeft === undefined) continue;
        const isAuto = seat.seatNumber === 1 && elapsedSeconds % 2 === 0;
        draft = unwrap(
          applyPick(
            draft,
            {
              seatNumber: seat.seatNumber,
              packNumber: pack.packNumber,
              slot: firstLeft.slot,
              auto: isAuto,
            },
            atSeconds(elapsedSeconds),
          ),
        ).draft;
        elapsedSeconds += 1;
      }
    }

    const replay = unwrap(reconstructReplay(draft));
    expect(replay.seats).toHaveLength(3);

    for (const seatReplay of replay.seats) {
      expect(seatReplay.steps).toHaveLength(9);
      expect(seatReplay.steps.map((step) => step.pickNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      expect(seatReplay.steps.map((step) => [step.round, step.pickInRound])).toEqual([
        [1, 1],
        [1, 2],
        [1, 3],
        [2, 1],
        [2, 2],
        [2, 3],
        [3, 1],
        [3, 2],
        [3, 3],
      ]);
      // Pack sizes shrink 3 -> 2 -> 1 in each round.
      expect(seatReplay.steps.map((step) => step.cardsInPack.length)).toEqual([
        3, 2, 1, 3, 2, 1, 3, 2, 1,
      ]);
      // Every step marks exactly its pickedCard as picked.
      for (const step of seatReplay.steps) {
        const marked = step.cardsInPack.filter((card) => card.picked);
        expect(marked).toEqual([step.pickedCard]);
      }
    }

    // Seat 1 had auto-picks recorded accurately.
    expect(replay.seats[1].steps.some((step) => step.pickedAuto)).toBe(true);
    expect(replay.seats[0].steps.every((step) => !step.pickedAuto)).toBe(true);
  });

  it("handles synchronous bot picks sharing the exact same timestamp", () => {
    let lobby = sampleLobby(["alice"]);
    lobby = unwrap(addBot(lobby, alice, atSeconds(1)));
    lobby = unwrap(addBot(lobby, alice, atSeconds(2)));
    let draft: Draft = startDraft(lobby, samplePacks(3, 3, 3), atSeconds(10));

    const chooseFirst = (pack: { cards: readonly { slot: number; pick: unknown }[] }) =>
      pack.cards.find((card) => card.pick === null)?.slot ?? 0;

    let stepTime = 10;
    const contextAt = (seconds: number): StepContext => ({
      now: atSeconds(seconds),
      cards: () => undefined,
      rng: seededRng(`s-${seconds}`),
    });

    draft = runBots(draft, contextAt(stepTime), chooseFirst).draft;
    while (draft.status === "drafting") {
      stepTime += 1;
      const pack = currentPack(draft, 0);
      if (pack === null) throw new Error("expected pack for seat 0");
      const slot = chooseFirst(pack);
      draft = unwrap(
        applyPick(
          draft,
          { seatNumber: 0, packNumber: pack.packNumber, slot, auto: false },
          atSeconds(stepTime),
        ),
      ).draft;
      draft = runBots(draft, contextAt(stepTime), chooseFirst).draft;
    }

    const replay = unwrap(reconstructReplay(draft));
    expect(replay.seats).toHaveLength(3);
    // Even though bots picked synchronously at the exact same timestamp, each pack shrinks 3 -> 2 -> 1.
    for (const seatReplay of replay.seats) {
      expect(seatReplay.steps.map((step) => step.cardsInPack.length)).toEqual([
        3, 2, 1, 3, 2, 1, 3, 2, 1,
      ]);
    }
  });

  it("excludes Cogwork Librarian from packs before it was put back in (cameFrom)", () => {
    // Two seats, 1 round of 4 cards in seat 0's pack and 4 cards in seat 1's pack.
    // Seat 0 drafts Cogwork Librarian first, then uses it on seat 1's pack to take 2 cards and
    // puts the Librarian into seat 1's pack.
    let draft = conspiracyTable(
      [
        [["Cogwork Librarian", "Grizzly Bears", "Giant Growth", "Shock"], [], []],
        [["Lightning Bolt", "Counterspell", "Dark Ritual", "Llanowar Elves"], [], []],
      ],
      { players: ["alice", "bob"] },
    );

    const cardFactsByPrinting = new Map<string, string>();
    for (const pack of draft.packs) {
      for (const card of pack.cards) {
        // conspiracyTable encodes names in printingId? Let's map from the known pack layout.
        cardFactsByPrinting.set(card.printingId, card.printingId);
      }
    }
    const cardNames: Record<string, string> = {
      [draft.packs[0].cards[0].printingId]: "Cogwork Librarian",
      [draft.packs[0].cards[1].printingId]: "Grizzly Bears",
      [draft.packs[0].cards[2].printingId]: "Giant Growth",
      [draft.packs[0].cards[3].printingId]: "Shock",
      [draft.packs[1].cards[0].printingId]: "Lightning Bolt",
      [draft.packs[1].cards[1].printingId]: "Counterspell",
      [draft.packs[1].cards[2].printingId]: "Dark Ritual",
      [draft.packs[1].cards[3].printingId]: "Llanowar Elves",
    };
    const contextAt = (seconds: number): StepContext => ({
      now: atSeconds(seconds),
      cards: (printingId) => {
        const name = cardNames[printingId];
        return name === undefined
          ? undefined
          : {
              name,
              rarity: "common",
              colors: [],
              manaCost: "{1}",
              manaValue: 1,
              typeLine: "Creature",
              producedMana: [],
              marketPrice: null,
              limitedScore: null,
            };
      },
      rng: seededRng(`c-${seconds}`),
    });

    // t=1: Seat 0 drafts Cogwork Librarian (pack 0, slot 0)
    draft = unwrap(
      draftStep(draft, { seatNumber: 0, packNumber: 0, slot: 0, auto: false }, contextAt(1)),
    ).draft;
    // t=2: Seat 1 drafts Lightning Bolt (pack 1, slot 0)
    draft = unwrap(
      draftStep(draft, { seatNumber: 1, packNumber: 1, slot: 0, auto: false }, contextAt(2)),
    ).draft;
    // t=3: Seat 0 uses Cogwork Librarian on pack 1 to draft Counterspell (slot 1) + Dark Ritual (slot 2)
    draft = unwrap(
      draftStep(
        draft,
        { seatNumber: 0, packNumber: 1, slot: 1, auto: false, choices: { librarians: 1 } },
        contextAt(3),
      ),
    ).draft;
    draft = unwrap(
      draftStep(draft, { seatNumber: 0, packNumber: 1, slot: 2, auto: false }, contextAt(4)),
    ).draft;
    // Now pack 1 has Llanowar Elves (slot 3) AND Cogwork Librarian (slot 4, cameFrom: 0:0).
    // Finish remaining picks cleanly.
    let second = 5;
    while (draft.status === "drafting") {
      for (const seat of draft.seats) {
        const pack = currentPack(draft, seat.seatNumber);
        if (pack === null) continue;
        const nextCard = pack.cards.find((card) => card.pick === null);
        if (nextCard === undefined) continue;
        draft = unwrap(
          draftStep(
            draft,
            {
              seatNumber: seat.seatNumber,
              packNumber: pack.packNumber,
              slot: nextCard.slot,
              auto: false,
            },
            contextAt(second),
          ),
        ).draft;
        second += 1;
      }
    }

    const replay = unwrap(reconstructReplay(draft));
    // Seat 1's P1P1 (t=2) from pack 1 should only have the original 4 cards, NOT the Librarian (slot 4).
    const seat1FirstPick = replay.seats[1].steps[0];
    expect(seat1FirstPick.packNumber).toBe(1);
    expect(seat1FirstPick.cardsInPack.map((card) => card.slot)).toEqual([0, 1, 2, 3]);

    // Seat 0's P1P2 and P1P3 (t=3, t=4) from pack 1 should also NOT see the Librarian yet.
    expect(replay.seats[0].steps[1].cardsInPack.map((card) => card.slot)).toEqual([1, 2, 3]);
    expect(replay.seats[0].steps[2].cardsInPack.map((card) => card.slot)).toEqual([2, 3]);

    // After Seat 0 returned the Librarian to pack 1, the next seat seeing pack 1 DOES see slot 4.
    const laterPack1Step = replay.seats[1].steps.find(
      (step) => step.packNumber === 1 && step.pickNumber > 1,
    );
    expect(laterPack1Step?.cardsInPack.map((card) => card.slot)).toContain(4);
  });
});
