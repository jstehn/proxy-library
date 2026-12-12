import { describe, expect, it } from "vitest";
import {
  clampSalt,
  formatExternalDataError,
  isCacheFresh,
  SALT_CARD_TTL_MS,
  saltTop100Threshold,
} from "./salt";

describe("salt domain helpers", () => {
  it("clamps salt scores to [0, 4] and rounds to 2 decimals", () => {
    expect(clampSalt(2.346)).toBe(2.35);
    expect(clampSalt(-0.5)).toBe(0);
    expect(clampSalt(5.2)).toBe(4);
    expect(clampSalt(null)).toBeNull();
    expect(clampSalt(undefined)).toBeNull();
    expect(clampSalt(Number.NaN)).toBeNull();
  });

  it("checks cache freshness against the provided TTL", () => {
    const fetchedAt = new Date("2026-12-01T00:00:00Z");
    const sixDaysLater = new Date("2026-12-07T00:00:00Z");
    const eightDaysLater = new Date("2026-12-09T00:00:00Z");
    expect(isCacheFresh(fetchedAt, sixDaysLater, SALT_CARD_TTL_MS)).toBe(true);
    expect(isCacheFresh(fetchedAt, eightDaysLater, SALT_CARD_TTL_MS)).toBe(false);
  });

  it("computes the Top 100 threshold from the lowest entry", () => {
    expect(saltTop100Threshold([])).toBe(0);
    expect(
      saltTop100Threshold([
        { rank: 1, cardName: "Stasis", slug: "stasis", oracleId: null, salt: 3.12 },
        { rank: 100, cardName: "Blood Moon", slug: "blood-moon", oracleId: null, salt: 1.92 },
      ]),
    ).toBe(1.92);
  });

  it("names both source and card in external data errors", () => {
    expect(
      formatExternalDataError({
        kind: "ExternalDataUnavailable",
        source: "EDHREC",
        subject: "Blood Moon",
        reason: "HTTP 503",
      }),
    ).toBe('EDHREC lookup failed for "Blood Moon": HTTP 503');
  });
});
