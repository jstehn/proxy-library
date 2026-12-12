import { describe, expect, it } from "vitest";
import { fixedClock } from "@/shared/kernel/testing";
import {
  httpEdhrecSaltGateway,
  httpScryfallRulingsGateway,
  parseEdhrecCardSaltJson,
  parseEdhrecTop100SaltJson,
  parseScryfallRulingsJson,
} from "./salt-gateway";

describe("salt & rulings gateways", () => {
  it("extracts salt from nested EDHREC card JSON and ignores extra fields", () => {
    const raw = {
      container: {
        json_dict: {
          card: {
            name: "Blood Moon",
            salt: 2.346,
            extraHugeBlob: "ignored",
          },
        },
      },
    };
    expect(parseEdhrecCardSaltJson(raw)).toBe(2.35);
    expect(parseEdhrecCardSaltJson({ salt: 1.5 })).toBe(1.5);
    expect(parseEdhrecCardSaltJson({})).toBeNull();
  });

  it("parses EDHREC Top 100 salt list and computes threshold", () => {
    const fetchedAt = new Date("2026-12-11T00:00:00Z");
    const snapshot = parseEdhrecTop100SaltJson(
      {
        container: {
          json_dict: {
            cardlists: [
              {
                cardviews: [
                  { name: "Stasis", sanitized: "stasis", salt: 3.12 },
                  { name: "Blood Moon", sanitized: "blood-moon", salt: 1.92 },
                ],
              },
            ],
          },
        },
      },
      fetchedAt,
    );

    expect(snapshot.threshold).toBe(1.92);
    expect(snapshot.entries).toHaveLength(2);
    expect(snapshot.entries[0]).toMatchObject({ rank: 1, cardName: "Stasis", salt: 3.12 });
  });

  it("returns card+source error on EDHREC HTTP failure and null on 404", async () => {
    const clock = fixedClock(new Date("2026-12-11T00:00:00Z"));
    const fetch404 = async () => new Response("Not Found", { status: 404 });
    const fetch500 = async () => new Response("Server Error", { status: 500 });

    const notFound = await httpEdhrecSaltGateway(fetch404, clock).cardSalt("unknown", "Unknown");
    expect(notFound).toEqual({ ok: true, value: null });

    const failed = await httpEdhrecSaltGateway(fetch500, clock).cardSalt(
      "blood-moon",
      "Blood Moon",
    );
    expect(failed).toEqual({
      ok: false,
      error: {
        kind: "ExternalDataUnavailable",
        source: "EDHREC",
        subject: "Blood Moon",
        reason: "HTTP 500",
      },
    });
  });

  it("parses Scryfall rulings and returns card+source error on HTTP failure", async () => {
    const parsed = parseScryfallRulingsJson({
      data: [{ published_at: "2020-08-07", source: "wotc", comment: "Swaps simultaneously." }],
    });
    expect(parsed).toEqual([
      { publishedAt: "2020-08-07", source: "wotc", comment: "Swaps simultaneously." },
    ]);

    const fetch502 = async () => new Response("Bad Gateway", { status: 502 });
    const failed = await httpScryfallRulingsGateway(fetch502).rulingsForCard(
      "sf-123",
      "Goblin Welder",
    );
    expect(failed).toEqual({
      ok: false,
      error: {
        kind: "ExternalDataUnavailable",
        source: "Scryfall",
        subject: "Goblin Welder",
        reason: "HTTP 502",
      },
    });
  });
});
