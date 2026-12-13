import { describe, expect, it } from "vitest";
import { seededRng } from "@/shared/kernel";
import { NO_RNG, sampleLobby, samplePacks, START } from "../testing/samples";
import { checkSeats, poolOf } from "./draft";
import { visibleTo } from "./visibility";
import { passPile, startWinston, takePile } from "./winston";

const at = (seconds: number) => new Date(START.getTime() + seconds * 1000);
const contextAt = (seconds: number) => ({ now: at(seconds), cards: () => undefined, rng: NO_RNG });

function startedWinston(cardsPerPack = 2) {
  const lobby = sampleLobby(["alice", "bob"], { style: "winston", maxSeats: 2 });
  // 2 seats x 3 packs x cardsPerPack cards total (12 cards when cardsPerPack = 2).
  return startWinston(lobby, samplePacks(2, 3, cardsPerPack), at(0), seededRng("winston-seed"));
}

describe("Winston draft (#92)", () => {
  it("enforces strictly 2 seats", () => {
    expect(checkSeats(1, "winston").ok).toBe(false);
    expect(checkSeats(2, "winston")).toEqual({ ok: true, value: 2 });
    expect(checkSeats(3, "winston").ok).toBe(false);
  });

  it("pools 6 packs into 1 face-down stack and 3 single-card piles, seat 0 active on Pile 1", () => {
    const draft = startedWinston(2); // 12 cards total
    expect(draft.status).toBe("drafting");
    expect(draft.winstonState?.activeSeat).toBe(0);
    expect(draft.winstonState?.currentPileIndex).toBe(0);
    expect(draft.winstonState?.piles.map((pile) => pile.length)).toEqual([1, 1, 1]);
    expect(draft.winstonState?.stack).toHaveLength(9);

    // Visibility: seat 0 sees Pile 1's cards; seat 1 only sees counts.
    const seatZeroView = visibleTo(draft, 0, contextAt(0));
    const seatOneView = visibleTo(draft, 1, contextAt(0));
    expect(seatZeroView.winston?.viewing?.pileIndex).toBe(0);
    expect(seatZeroView.winston?.viewing?.cards).toHaveLength(1);
    expect(seatOneView.winston?.viewing).toBeNull();
    expect(seatOneView.winston?.stackCount).toBe(9);
    expect(seatOneView.winston?.piles).toEqual([1, 1, 1]);
  });

  it("rejects actions from the non-active seat", () => {
    const draft = startedWinston(2);
    expect(takePile(draft, 1, at(5))).toEqual({ ok: false, error: { kind: "NotYourTurn" } });
    expect(passPile(draft, 1, at(5))).toEqual({ ok: false, error: { kind: "NotYourTurn" } });
  });

  it("adds 1 card on pass (Pile 1 -> 2 -> 3 -> blind top card) and replenishes on take", () => {
    let draft = startedWinston(2); // 9 in stack, piles [1, 1, 1]

    // Seat 0 passes Pile 1 -> Pile 1 becomes 2 cards, stack 8, now looking at Pile 2.
    const passOne = passPile(draft, 0, at(1));
    if (!passOne.ok) throw new Error(passOne.error.kind);
    draft = passOne.value;
    expect(draft.winstonState?.activeSeat).toBe(0);
    expect(draft.winstonState?.currentPileIndex).toBe(1);
    expect(draft.winstonState?.piles.map((pile) => pile.length)).toEqual([2, 1, 1]);
    expect(draft.winstonState?.stack).toHaveLength(8);

    // Seat 0 passes Pile 2 -> Pile 2 becomes 2 cards, stack 7, now looking at Pile 3.
    const passTwo = passPile(draft, 0, at(2));
    if (!passTwo.ok) throw new Error(passTwo.error.kind);
    draft = passTwo.value;
    expect(draft.winstonState?.currentPileIndex).toBe(2);
    expect(draft.winstonState?.piles.map((pile) => pile.length)).toEqual([2, 2, 1]);

    // Seat 0 passes Pile 3 -> Pile 3 becomes 2 cards, seat 0 takes top of stack blind, turn -> seat 1.
    const passThree = passPile(draft, 0, at(3));
    if (!passThree.ok) throw new Error(passThree.error.kind);
    draft = passThree.value;
    expect(draft.winstonState?.activeSeat).toBe(1);
    expect(draft.winstonState?.currentPileIndex).toBe(0);
    expect(draft.winstonState?.piles.map((pile) => pile.length)).toEqual([2, 2, 2]);
    expect(draft.winstonState?.stack).toHaveLength(5);
    expect(poolOf(draft, 0)).toHaveLength(1);
    expect(poolOf(draft, 0)[0].pick?.random).toBe(true);

    // Seat 1 takes Pile 1 (2 cards) -> Pile 1 replenished to 1 card from stack, turn -> seat 0.
    const takeOne = takePile(draft, 1, at(4));
    if (!takeOne.ok) throw new Error(takeOne.error.kind);
    draft = takeOne.value;
    expect(draft.winstonState?.activeSeat).toBe(0);
    expect(draft.winstonState?.piles.map((pile) => pile.length)).toEqual([1, 2, 2]);
    expect(draft.winstonState?.stack).toHaveLength(4);
    expect(poolOf(draft, 1)).toHaveLength(2);
  });

  it("finishes when stack and all three piles are empty, accounting for every card", () => {
    let draft = startedWinston(2); // 12 cards total
    let seconds = 1;
    while (draft.status === "drafting") {
      const seat = draft.winstonState?.activeSeat ?? 0;
      const taken = takePile(draft, seat, at(seconds++));
      if (!taken.ok) throw new Error(taken.error.kind);
      draft = taken.value;
    }
    expect(draft.status).toBe("finished");
    expect(draft.winstonState?.stack).toHaveLength(0);
    expect(draft.winstonState?.piles).toEqual([[], [], []]);
    expect(poolOf(draft, 0).length + poolOf(draft, 1).length).toBe(12);
  });

  it("refuses to pass when the stack is empty and no later non-empty pile remains", () => {
    let draft = startedWinston(1); // 6 cards: piles [1, 1, 1], stack 3
    // Drain the stack by taking piles until stack is empty and only Pile 3 remains.
    let seconds = 1;
    while (draft.status === "drafting" && (draft.winstonState?.stack.length ?? 0) > 0) {
      const seat = draft.winstonState?.activeSeat ?? 0;
      const taken = takePile(draft, seat, at(seconds++));
      if (!taken.ok) throw new Error(taken.error.kind);
      draft = taken.value;
    }
    // Now stack is empty; pass until we reach the last non-empty pile, then passing must fail.
    while (
      draft.winstonState !== null &&
      draft.winstonState.piles
        .slice(draft.winstonState.currentPileIndex + 1)
        .some((p) => p.length > 0)
    ) {
      const passed = passPile(draft, draft.winstonState.activeSeat, at(seconds++));
      if (!passed.ok) throw new Error(passed.error.kind);
      draft = passed.value;
    }
    const blocked = passPile(draft, draft.winstonState?.activeSeat ?? 0, at(seconds++));
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error.kind).toBe("AbilityUnavailable");
  });
});
