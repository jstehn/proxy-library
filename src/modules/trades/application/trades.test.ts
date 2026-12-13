import { testActor } from "@/modules/accounts/testing/actors";
import { beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "@/modules/accounts";
import { inMemoryEventRecorder } from "@/modules/activity/testing/fakes";
import { inMemoryCollectionRepository, sampleGain } from "@/modules/collection/game/testing/fakes";
import { inMemoryWalletServices } from "@/modules/wallet/testing/fakes";
import { Cents, err, UserId } from "@/shared/kernel";
import { inMemoryUnitOfWork } from "@/shared/kernel/testing";
import {
  holdingsFrom,
  inMemoryTradePlayers,
  inMemoryTradeRepository,
  tradeCard,
} from "../testing/fakes";
import { MAX_OPEN_PROPOSALS, TRADE_EXPIRY_MS } from "../domain/trade";
import type { TradeNotification } from "./ports";
import { makeTrades } from "./trades";

function actor(id: string): Actor {
  return testActor({ name: id });
}

const alice = actor("alice");
const bob = actor("bob");
const now = new Date("2026-01-07T10:00:00Z");
const money = (from: "proposer" | "recipient", cents: number) => ({
  kind: "money" as const,
  from,
  amount: Cents.of(cents),
});

let wallet: ReturnType<typeof inMemoryWalletServices>;
let collection: ReturnType<typeof inMemoryCollectionRepository>;
let repository: ReturnType<typeof inMemoryTradeRepository>;
let trades: ReturnType<typeof makeTrades>;
let events: ReturnType<typeof inMemoryEventRecorder>;
let tradePlayers: ReturnType<typeof inMemoryTradePlayers>;
let currentTime: Date;
let sentNotifications: TradeNotification[];
let notifierShouldThrow: boolean;

beforeEach(async () => {
  wallet = inMemoryWalletServices(["alice", "bob"]);
  collection = inMemoryCollectionRepository();
  repository = inMemoryTradeRepository();
  events = inMemoryEventRecorder();
  tradePlayers = inMemoryTradePlayers(["alice", "bob"]);
  currentTime = now;
  sentNotifications = [];
  notifierShouldThrow = false;
  const services = {
    events,
    ...wallet.services,
    collection,
    trades: repository,
    tradePlayers,
    holdings: holdingsFrom(collection.quantity),
  };
  trades = makeTrades({
    unitOfWork: inMemoryUnitOfWork(services),
    clock: { now: () => currentTime },
    notifier: {
      async notify(notification) {
        if (notifierShouldThrow) throw new Error("webhook down");
        sentNotifications.push(notification);
      },
    },
  });
  // Alice has 2 Bolts, Bob has a Sol Ring; both wallets open with $50.
  await collection.receive(alice.userId, [sampleGain("bolt", 2)], {
    source: "store",
    ref: "x",
    at: now,
  });
  await collection.receive(bob.userId, [sampleGain("ring", 1)], {
    source: "store",
    ref: "x",
    at: now,
  });
  for (const player of [alice, bob])
    await wallet.services.wallets.openAccountIfMissing({
      userId: player.userId,
      allowancePaidThrough: now,
      openedAt: now,
    });
  await wallet.services.wallets.appendEntries([
    {
      userId: alice.userId,
      amount: Cents.of(5000),
      kind: "grant",
      note: null,
      createdBy: null,
      effectiveAt: now,
      ref: null,
    },
    {
      userId: bob.userId,
      amount: Cents.of(5000),
      kind: "grant",
      note: null,
      createdBy: null,
      effectiveAt: now,
      ref: null,
    },
  ]);
});

async function propose(items: Parameters<typeof trades.proposeTrade>[1]["items"]) {
  const result = await trades.proposeTrade(alice, {
    recipientId: bob.userId,
    items,
    message: "deal?",
  });
  if (!result.ok) throw new Error(result.error.kind);
  return result.value;
}

const balance = (player: Actor) => wallet.services.wallets.balance(player.userId);

describe("proposeTrade", () => {
  it("refuses yourself, strangers, and offers you can't make (rules 2, 3)", async () => {
    expect(
      await trades.proposeTrade(alice, {
        recipientId: alice.userId,
        items: [tradeCard("proposer", "bolt")],
        message: "",
      }),
    ).toEqual(err({ kind: "CannotTradeWithYourself" }));
    expect(
      await trades.proposeTrade(alice, {
        recipientId: UserId.of("nobody"),
        items: [tradeCard("proposer", "bolt")],
        message: "",
      }),
    ).toEqual(err({ kind: "PlayerNotFound" }));
    expect(
      await trades.proposeTrade(alice, {
        recipientId: bob.userId,
        items: [tradeCard("proposer", "bolt", 3)],
        message: "",
      }),
    ).toEqual(
      err({
        kind: "OfferNotPossible",
        shortfall: {
          what: "cards",
          side: "proposer",
          printingId: "bolt",
          finish: "nonfoil",
          owned: 2,
          needed: 3,
        },
      }),
    );
    expect(
      await trades.proposeTrade(alice, {
        recipientId: bob.userId,
        items: [tradeCard("recipient", "bolt")],
        message: "",
      }),
    ).toMatchObject({
      ok: false,
      error: { kind: "OfferNotPossible", shortfall: { side: "recipient" } },
    });
  });
});

describe("acceptTrade (rules 4 and 5)", () => {
  it("moves every card and every cent, both ways, logged against the trade", async () => {
    const id = await propose([
      tradeCard("proposer", "bolt", 2),
      money("proposer", 300),
      tradeCard("recipient", "ring"),
    ]);
    expect(await trades.acceptTrade(bob, id)).toEqual({ ok: true, value: undefined });

    expect(collection.quantity(alice.userId, "bolt")).toBe(0);
    expect(collection.quantity(bob.userId, "bolt")).toBe(2);
    expect(collection.quantity(alice.userId, "ring")).toBe(1);
    expect(collection.quantity(bob.userId, "ring")).toBe(0);
    expect(await balance(alice)).toBe(4700);
    expect(await balance(bob)).toBe(5300);
    expect(repository.get(id)?.status).toBe("accepted");
    expect(events.recorded.map((entry) => entry.event)).toEqual([
      {
        kind: "trade",
        actorId: bob.userId,
        otherId: alice.userId,
        cardsMoved: 3,
        moneyChanged: true,
      },
    ]);
    expect(
      collection.log
        .filter((entry) => entry.source === "trade")
        .every((entry) => entry.ref === `trade:${id}`),
    ).toBe(true);
  });

  it("refuses when the proposer no longer has the cards, leaving the trade proposed", async () => {
    const id = await propose([tradeCard("proposer", "bolt", 2)]);
    await collection.remove(alice.userId, [sampleGain("bolt", 1)], {
      source: "sale",
      ref: "store:9",
      at: now,
    });
    expect(await trades.acceptTrade(bob, id)).toEqual(
      err({
        kind: "NoLongerPossible",
        shortfall: {
          what: "cards",
          side: "proposer",
          printingId: "bolt",
          finish: "nonfoil",
          owned: 1,
          needed: 2,
        },
      }),
    );
    expect(repository.get(id)?.status).toBe("proposed");
  });

  it("refuses when someone can no longer pay", async () => {
    const id = await propose([tradeCard("proposer", "bolt"), money("recipient", 5000)]);
    await wallet.services.wallets.appendEntries([
      {
        userId: bob.userId,
        amount: Cents.of(-100),
        kind: "correction",
        note: "x",
        createdBy: null,
        effectiveAt: now,
        ref: null,
      },
    ]);
    expect(await trades.acceptTrade(bob, id)).toMatchObject({
      ok: false,
      error: {
        kind: "NoLongerPossible",
        shortfall: { what: "money", side: "recipient", needed: 5000 },
      },
    });
  });

  it("can't be accepted twice, or by the proposer", async () => {
    const id = await propose([tradeCard("proposer", "bolt")]);
    expect(await trades.acceptTrade(alice, id)).toEqual(err({ kind: "TradeNotFound" }));
    await trades.acceptTrade(bob, id);
    expect(await trades.acceptTrade(bob, id)).toEqual(
      err({ kind: "AlreadyDecided", status: "accepted" }),
    );
  });

  it("refuses to complete a trade if a player was disabled after proposal", async () => {
    const id = await propose([tradeCard("proposer", "bolt")]);
    const originalIsActive = tradePlayers.isActive;
    tradePlayers.isActive = async (userId) =>
      userId === alice.userId ? false : originalIsActive(userId);
    expect(await trades.acceptTrade(bob, id)).toEqual(err({ kind: "PlayerNotFound" }));
    expect(repository.get(id)?.status).toBe("proposed");
    expect(collection.quantity(alice.userId, "bolt")).toBe(2);
  });
});

describe("decline, cancel and counter", () => {
  it("declines and cancels without moving anything", async () => {
    const first = await propose([tradeCard("proposer", "bolt")]);
    const second = await propose([tradeCard("proposer", "bolt")]);
    expect((await trades.declineTrade(bob, first)).ok).toBe(true);
    expect((await trades.cancelTrade(alice, second)).ok).toBe(true);
    expect(repository.get(first)?.status).toBe("declined");
    expect(repository.get(second)?.status).toBe("cancelled");
    expect(collection.quantity(alice.userId, "bolt")).toBe(2);
  });

  it("counters: the original is 'countered' and a new proposal goes the other way", async () => {
    const original = await propose([tradeCard("proposer", "bolt", 2)]);
    const counter = await trades.counterTrade(bob, original, {
      items: [tradeCard("proposer", "ring"), tradeCard("recipient", "bolt", 1)],
      message: "one Bolt?",
    });
    if (!counter.ok) throw new Error(counter.error.kind);
    expect(repository.get(original)?.status).toBe("countered");
    expect(repository.get(counter.value)).toMatchObject({
      proposerId: "bob",
      recipientId: "alice",
      replacesId: original,
      status: "proposed",
    });
    expect((await trades.acceptTrade(alice, counter.value)).ok).toBe(true);
    expect(collection.quantity(bob.userId, "bolt")).toBe(1);
  });
});

describe("expiry, open-proposal cap and trade notifications", () => {
  it("sets expiresAt 7 days out and expires stale proposals", async () => {
    const id = await propose([tradeCard("proposer", "bolt")]);
    expect(repository.get(id)?.expiresAt).toEqual(new Date(now.getTime() + TRADE_EXPIRY_MS));

    // Before expiry: nothing expires.
    currentTime = new Date(now.getTime() + TRADE_EXPIRY_MS - 1_000);
    expect(await trades.expireStaleTrades()).toBe(0);
    expect(repository.get(id)?.status).toBe("proposed");

    // At expiry: accept is rejected as expired and the sweep marks it expired.
    currentTime = new Date(now.getTime() + TRADE_EXPIRY_MS);
    expect(await trades.acceptTrade(bob, id)).toEqual(
      err({ kind: "AlreadyDecided", status: "expired" }),
    );
    expect(await trades.expireStaleTrades()).toBe(1);
    expect(repository.get(id)?.status).toBe("expired");
    expect(repository.get(id)?.decidedAt).toEqual(currentTime);
  });

  it("caps open proposals per proposer at MAX_OPEN_PROPOSALS", async () => {
    for (let index = 0; index < MAX_OPEN_PROPOSALS; index += 1) {
      await propose([tradeCard("proposer", "bolt")]);
    }
    expect(
      await trades.proposeTrade(alice, {
        recipientId: bob.userId,
        items: [tradeCard("proposer", "bolt")],
        message: "one too many",
      }),
    ).toEqual(err({ kind: "TooManyOpenTrades", max: MAX_OPEN_PROPOSALS }));
  });

  it("notifies the other player on propose, counter, accept, and decline without failing on errors", async () => {
    const id = await propose([tradeCard("proposer", "bolt")]);
    expect(sentNotifications).toEqual([
      { tradeId: id, recipientUserId: bob.userId, kind: "proposed", actorName: alice.displayName },
    ]);

    const counter = await trades.counterTrade(bob, id, {
      items: [tradeCard("proposer", "ring"), tradeCard("recipient", "bolt")],
      message: "how about this?",
    });
    if (!counter.ok) throw new Error(counter.error.kind);
    expect(sentNotifications[1]).toEqual({
      tradeId: counter.value,
      recipientUserId: alice.userId,
      kind: "countered",
      actorName: bob.displayName,
    });

    await trades.acceptTrade(alice, counter.value);
    expect(sentNotifications[2]).toEqual({
      tradeId: counter.value,
      recipientUserId: bob.userId,
      kind: "accepted",
      actorName: alice.displayName,
    });

    // Delivery errors are swallowed so the trade still succeeds.
    notifierShouldThrow = true;
    const third = await propose([tradeCard("proposer", "ring")]);
    expect((await trades.declineTrade(bob, third)).ok).toBe(true);
    expect(repository.get(third)?.status).toBe("declined");
  });
});
