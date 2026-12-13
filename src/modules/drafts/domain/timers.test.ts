import { describe, expect, it } from "vitest";
import { UserId } from "@/shared/kernel";
import { NO_RNG, samplePacks, sampleLobby, START } from "../testing/samples";
import {
  DEFAULT_GRACE_BUDGET_SECONDS,
  addBot,
  currentPack,
  pickSecondsFor,
  poolOf,
  queueOf,
  startDraft,
  type Draft,
} from "./draft";
import { applyPick } from "./steps";
import {
  GRACE_SECONDS,
  isAway,
  markPresence,
  pickForAway,
  runBots,
  runTimers,
  type ChooseCard,
} from "./timers";

const at = (seconds: number) => new Date(START.getTime() + seconds * 1000);
/** What the engine needs at a moment: no card has a draft ability in these tests. */
const contextAtSeconds = (seconds: number) => ({
  now: at(seconds),
  cards: () => undefined,
  rng: NO_RNG,
});
const alice = UserId.of("alice");
const bob = UserId.of("bob");
/** Always takes the last card left: easy to tell apart from a player's first-card picks. */
const lastCard: ChooseCard = (pack) =>
  Math.max(...pack.cards.filter((c) => c.pick === null).map((c) => c.slot));

function started(timer: Draft["timer"] = { kind: "on", secondsPerPick: 90 }): Draft {
  return startDraft(sampleLobby(["alice", "bob"], { timer }), samplePacks(2, 3, 3), at(0));
}

/** Both players are here at `seconds`. */
function bothHere(draft: Draft, seconds: number): Draft {
  return markPresence(markPresence(draft, alice, true, at(seconds)), bob, true, at(seconds));
}

describe("deadlines (rule 9)", () => {
  it("start when a pack reaches the front, and don't move while it stays there", () => {
    const draft = started();
    expect(draft.seats.map((seat) => seat.deadline)).toEqual([at(90), at(90)]);
    const pack = currentPack(draft, 0);
    if (pack === null) throw new Error("no pack");
    const picked = applyPick(
      draft,
      { seatNumber: 0, packNumber: pack.packNumber, slot: 0, auto: false },
      at(30),
    );
    if (!picked.ok) throw new Error(picked.error.kind);
    // Alice's pack went to the back of Bob's queue, so Alice waits with no deadline. Bob's own
    // pack is still in front of him, so his deadline stays where it was.
    expect(picked.value.draft.seats.map((seat) => seat.deadline)).toEqual([null, at(90)]);
  });

  it("don't exist with the timer off", () => {
    expect(started({ kind: "off" }).seats.map((seat) => seat.deadline)).toEqual([null, null]);
  });
});

describe("presence", () => {
  it("is away with no heartbeat for 40 seconds, and only a change of state bumps the version", () => {
    let draft = started();
    expect(isAway(draft.seats[0], at(1))).toBe(true); // never seen
    draft = markPresence(draft, alice, true, at(1));
    const version = draft.version;
    expect(isAway(draft.seats[0], at(41))).toBe(false);
    expect(isAway(draft.seats[0], at(42))).toBe(true);
    draft = markPresence(draft, alice, true, at(20)); // a heartbeat: still here
    expect(draft.version).toBe(version);
    draft = markPresence(draft, alice, false, at(25)); // the tab closed
    expect(draft.version).toBe(version + 1);
    expect(isAway(draft.seats[0], at(25))).toBe(true);
  });
});

describe("runTimers (rule 10)", () => {
  it("does nothing before a deadline", () => {
    const draft = started();
    expect(runTimers(draft, contextAtSeconds(89), lastCard)).toEqual({
      draft,
      autoPicks: [],
      extensions: 0,
    });
  });

  it("auto-picks for a player who is here but didn't pick", () => {
    const draft = bothHere(started(), 80);
    const outcome = runTimers(draft, contextAtSeconds(90), lastCard);
    expect(outcome.extensions).toBe(0);
    expect(outcome.autoPicks.map((pick) => [pick.seatNumber, pick.card.slot])).toEqual([
      [0, 2],
      [1, 2],
    ]);
    expect(poolOf(outcome.draft, 0)[0].pick?.auto).toBe(true);
  });

  it("gives an away player grace until the budget is used up, then picks", () => {
    let draft = markPresence(started(), bob, true, at(0)); // alice never connects
    let now = 90;
    const extensionsForAlice: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      draft = markPresence(draft, bob, true, at(now)); // bob stays
      const outcome = runTimers(draft, contextAtSeconds(now), lastCard);
      draft = outcome.draft;
      const aliceSeat = draft.seats[0];
      extensionsForAlice.push(aliceSeat.graceUsedSeconds);
      if (aliceSeat.deadline === null) break;
      now = (aliceSeat.deadline.getTime() - START.getTime()) / 1000;
    }
    // 120 + 120 + 60 = 300 seconds of grace, then the timer picks for her.
    expect(extensionsForAlice).toEqual([
      GRACE_SECONDS,
      2 * GRACE_SECONDS,
      DEFAULT_GRACE_BUDGET_SECONDS,
      DEFAULT_GRACE_BUDGET_SECONDS,
    ]);
    expect(poolOf(draft, 0)).toHaveLength(1);
    expect(poolOf(draft, 0)[0].pick?.auto).toBe(true);
  });

  it("never picks with the timer off, but the host can pick for an away player", () => {
    const draft = started({ kind: "off" });
    expect(runTimers(draft, contextAtSeconds(10_000), lastCard).autoPicks).toEqual([]);
    const here = markPresence(draft, bob, true, at(100));
    expect(pickForAway(here, 1, contextAtSeconds(100), lastCard)).toEqual({
      ok: false,
      error: { kind: "NotAway" },
    });
    const picked = pickForAway(here, 1, contextAtSeconds(200), lastCard); // bob's last heartbeat was 100 s ago
    expect(picked.ok && picked.value.card?.slot).toBe(2);
  });
});

describe("runBots (rule 16)", () => {
  it("lets bots pick as soon as a pack reaches them, until a person has to pick", () => {
    let lobby = sampleLobby(["alice"]);
    for (let i = 0; i < 3; i += 1) {
      const added = addBot(lobby, alice, at(i + 1));
      if (!added.ok) throw new Error(added.error.kind);
      lobby = added.value;
    }
    const started = startDraft(lobby, samplePacks(4, 3, 3), at(10));
    const { draft, picks } = runBots(started, contextAtSeconds(10), lastCard);
    // Packs pass left: bot 1 picks from its pack; bot 2 from its own and bot 1's; bot 3 from all
    // three. Bot 1's pack is then empty, and the two others wait behind Alice's own pack.
    expect(picks).toBe(1 + 2 + 3);
    expect(queueOf(draft, 0).map((pack) => pack.openedBySeat)).toEqual([0, 3, 2]);
    // A bot is never away, however long since anyone heard from it.
    const bots = draft.seats.filter((seat) => seat.botNumber !== null);
    expect(bots.some((seat) => isAway(seat, at(9_999)))).toBe(false);
  });
});

describe("shrinking pick timer and host-set grace (#95)", () => {
  it("scales pick seconds with cards remaining down to a 10s floor and never above baseSeconds", () => {
    expect(pickSecondsFor(90, 15, false)).toBe(90);
    expect(pickSecondsFor(90, 3, false)).toBe(90);
    expect(pickSecondsFor(90, 15, true)).toBe(90);
    expect(pickSecondsFor(90, 18, true)).toBe(90);
    expect(pickSecondsFor(90, 10, true)).toBe(60);
    expect(pickSecondsFor(90, 5, true)).toBe(30);
    expect(pickSecondsFor(90, 3, true)).toBe(18);
    expect(pickSecondsFor(90, 1, true)).toBe(10);
    expect(pickSecondsFor(30, 1, true)).toBe(10);
  });

  it("applies shrinking pick deadlines in refreshDeadlines when shrinkingTimer is true", () => {
    const lobby: Draft = {
      ...sampleLobby(["alice", "bob"], { timer: { kind: "on", secondsPerPick: 90 } }),
      shrinkingTimer: true,
    };
    // 3-card packs: pickSecondsFor(90, 3, true) = 18s.
    const draft = startDraft(lobby, samplePacks(2, 3, 3), at(0));
    expect(draft.seats.map((seat) => seat.deadline)).toEqual([at(18), at(18)]);
  });

  it("disables grace when graceBudgetSeconds is 0 and respects a custom budget", () => {
    const noGraceLobby: Draft = {
      ...sampleLobby(["alice", "bob"], { timer: { kind: "on", secondsPerPick: 90 } }),
      graceBudgetSeconds: 0,
    };
    const noGraceDraft = markPresence(
      startDraft(noGraceLobby, samplePacks(2, 3, 3), at(0)),
      bob,
      true,
      at(80),
    );
    const noGraceOutcome = runTimers(noGraceDraft, contextAtSeconds(90), lastCard);
    expect(noGraceOutcome.extensions).toBe(0);
    expect(noGraceOutcome.autoPicks.some((pick) => pick.seatNumber === 0)).toBe(true);

    const shortGraceLobby: Draft = {
      ...sampleLobby(["alice", "bob"], { timer: { kind: "on", secondsPerPick: 90 } }),
      graceBudgetSeconds: 180,
    };
    let draft = markPresence(
      startDraft(shortGraceLobby, samplePacks(2, 3, 3), at(0)),
      bob,
      true,
      at(0),
    );
    let now = 90;
    const used: number[] = [];
    for (let step = 0; step < 3; step += 1) {
      draft = markPresence(draft, bob, true, at(now));
      const outcome = runTimers(draft, contextAtSeconds(now), lastCard);
      draft = outcome.draft;
      used.push(draft.seats[0].graceUsedSeconds);
      if (draft.seats[0].deadline === null) break;
      now = (draft.seats[0].deadline.getTime() - START.getTime()) / 1000;
    }
    // 120 + 60 = 180 seconds of grace, then auto-picked.
    expect(used).toEqual([120, 180, 180]);
    expect(poolOf(draft, 0)).toHaveLength(1);
  });
});
