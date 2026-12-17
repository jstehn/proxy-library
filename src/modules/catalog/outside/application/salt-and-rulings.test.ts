import { describe, expect, it } from "vitest";
import { fixedClock } from "@/shared/kernel/testing";
import { makeRulingsLookup, makeSaltLookup } from "./salt-and-rulings";
import {
  inMemoryEdhrecSaltGateway,
  inMemoryRulingsCacheRepository,
  inMemorySaltCacheRepository,
  inMemoryScryfallRulingsGateway,
} from "../testing/fakes";

describe("makeSaltLookup", () => {
  it("serves fresh cached salt without calling the gateway, and refreshes stale/missing cards", async () => {
    const now = new Date("2026-12-11T12:00:00Z");
    const clock = fixedClock(now);
    const cache = inMemorySaltCacheRepository([
      {
        oracleId: "o-sol-ring",
        cardName: "Sol Ring",
        slug: "sol-ring",
        salt: 0.42,
        fetchedAt: new Date("2026-12-10T12:00:00Z"), // 1 day old -> fresh (< 7d)
      },
      {
        oracleId: "o-blood-moon",
        cardName: "Blood Moon",
        slug: "blood-moon",
        salt: 2.1,
        fetchedAt: new Date("2026-12-01T00:00:00Z"), // 10 days old -> stale (> 7d)
      },
    ]);
    const fake = inMemoryEdhrecSaltGateway({
      saltsBySlug: {
        "blood-moon": 2.45,
        vandalblast: 1.18,
      },
    });
    const service = makeSaltLookup({ cache, gateway: fake.gateway, clock });

    const result = await service.getCardSalts([
      { oracleId: "o-sol-ring", cardName: "Sol Ring" },
      { oracleId: "o-blood-moon", cardName: "Blood Moon" },
      { oracleId: "o-vandalblast", cardName: "Vandalblast" },
    ]);

    expect(result.errors).toEqual([]);
    expect(fake.cardCalls).toEqual(["blood-moon", "vandalblast"]);
    expect(cache.upsertBatchCalls).toBe(1);
    expect(result.salts.get("o-sol-ring")?.salt).toBe(0.42);
    expect(result.salts.get("o-blood-moon")?.salt).toBe(2.45);
    expect(result.salts.get("o-vandalblast")?.salt).toBe(1.18);
  });

  it("returns contextual card+source errors and preserves stale cached values on gateway failure", async () => {
    const clock = fixedClock(new Date("2026-12-11T12:00:00Z"));
    const cache = inMemorySaltCacheRepository([
      {
        oracleId: "o-blood-moon",
        cardName: "Blood Moon",
        slug: "blood-moon",
        salt: 2.1,
        fetchedAt: new Date("2026-12-01T00:00:00Z"),
      },
    ]);
    const fake = inMemoryEdhrecSaltGateway({
      failingSlugs: { "blood-moon": "HTTP 503" },
    });
    const service = makeSaltLookup({ cache, gateway: fake.gateway, clock });

    const result = await service.getCardSalts([
      { oracleId: "o-blood-moon", cardName: "Blood Moon" },
    ]);

    expect(result.salts.get("o-blood-moon")?.salt).toBe(2.1);
    expect(result.errors).toEqual([
      {
        kind: "ExternalDataUnavailable",
        source: "EDHREC",
        subject: "Blood Moon",
        reason: "HTTP 503",
      },
    ]);
  });

  it("caches Top 100 salt list for 24h", async () => {
    const clock = fixedClock(new Date("2026-12-11T12:00:00Z"));
    const cache = inMemorySaltCacheRepository();
    const fake = inMemoryEdhrecSaltGateway({
      top100Entries: [
        { rank: 1, cardName: "Stasis", slug: "stasis", oracleId: null, salt: 3.12 },
        { rank: 100, cardName: "Blood Moon", slug: "blood-moon", oracleId: null, salt: 1.92 },
      ],
      fetchedAt: clock.now(),
    });
    const service = makeSaltLookup({ cache, gateway: fake.gateway, clock });

    const first = await service.getTop100Salt();
    const second = await service.getTop100Salt();

    expect(fake.top100Calls).toBe(1);
    expect(first.snapshot?.threshold).toBe(1.92);
    expect(second.snapshot?.entries).toHaveLength(2);
  });
});

describe("makeRulingsLookup", () => {
  it("caches Scryfall rulings for 24h and returns at most maxPerCard most recent", async () => {
    const clock = fixedClock(new Date("2026-12-11T12:00:00Z"));
    const cache = inMemoryRulingsCacheRepository();
    const fake = inMemoryScryfallRulingsGateway({
      rulingsByScryfallId: {
        "sf-welder": [
          { publishedAt: "2004-10-04", source: "wotc", comment: "Oldest ruling." },
          { publishedAt: "2020-08-07", source: "wotc", comment: "Newest ruling." },
          { publishedAt: "2016-06-08", source: "wotc", comment: "Middle ruling." },
        ],
      },
    });
    const service = makeRulingsLookup({ cache, gateway: fake.gateway, clock });

    const first = await service.getRulingsForCards(
      [{ oracleId: "o-welder", scryfallId: "sf-welder", cardName: "Goblin Welder" }],
      { maxPerCard: 2 },
    );
    const second = await service.getRulingsForCards(
      [{ oracleId: "o-welder", scryfallId: "sf-welder", cardName: "Goblin Welder" }],
      { maxPerCard: 2 },
    );

    expect(fake.calls).toEqual(["sf-welder"]);
    expect(first.rulingsByOracleId.get("o-welder")?.map((r) => r.publishedAt)).toEqual([
      "2020-08-07",
      "2016-06-08",
    ]);
    expect(second.rulingsByOracleId.get("o-welder")).toHaveLength(2);
  });
});
