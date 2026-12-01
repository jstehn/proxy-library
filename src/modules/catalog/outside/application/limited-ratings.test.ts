import { describe, expect, it } from "vitest";
import type { UnitOfWork } from "@/shared/kernel";
import { makeLimitedRatingsSync } from "./limited-ratings";
import type {
  LimitedRatingRow,
  LimitedRatingsRepository,
  OutsideServices,
  SeventeenLandsGateway,
} from "./ports";

function setup(gateway: SeventeenLandsGateway) {
  const saved: Array<{ setCode: string; rows: readonly LimitedRatingRow[] }> = [];
  const asked: string[] = [];
  const repository: LimitedRatingsRepository = {
    async resolveOracleIds(setCode, names) {
      asked.push(setCode);
      return new Map(names.filter((name) => name !== "Mystery").map((name) => [name, `o-${name}`]));
    },
    async replaceSetRatings(setCode, rows) {
      saved.push({ setCode, rows });
    },
  };
  const unitOfWork: UnitOfWork<OutsideServices> = {
    async run(work) {
      return work({ limitedRatings: repository }) as never;
    },
  };
  const sync = makeLimitedRatingsSync({
    unitOfWork,
    seventeenLands: gateway,
    clock: { now: () => new Date("2026-12-01T00:00:00Z") },
  });
  return { sync, saved, asked };
}

describe("syncLimitedRatings", () => {
  it("saves GIH WR per matched card and lists the names it couldn't match", async () => {
    const { sync, saved } = setup({
      async gameInHandTotals() {
        return [
          { name: "Shock", gamesInHand: 200, winsInHand: 110 },
          { name: "Mystery", gamesInHand: 50, winsInHand: 20 },
        ];
      },
    });
    const summary = await sync.syncLimitedRatings({ expansion: "fdn" });
    expect(summary).toEqual({ setCode: "FDN", notFound: false, saved: 1, unmatched: ["Mystery"] });
    expect(saved).toEqual([
      { setCode: "FDN", rows: [{ oracleId: "o-Shock", gamesInHand: 200, winRateInHand: 0.55 }] },
    ]);
  });

  it("saves under our set code when it differs from 17Lands'", async () => {
    const { sync, saved, asked } = setup({
      async gameInHandTotals() {
        return [{ name: "Shock", gamesInHand: 10, winsInHand: 5 }];
      },
    });
    await sync.syncLimitedRatings({ expansion: "DFT", setCode: "dft2" });
    expect(asked).toEqual(["DFT2"]);
    expect(saved[0]?.setCode).toBe("DFT2");
  });

  it("changes nothing when 17Lands has no dump for the set", async () => {
    const { sync, saved } = setup({
      async gameInHandTotals() {
        return null;
      },
    });
    expect(await sync.syncLimitedRatings({ expansion: "LEA" })).toEqual({
      setCode: "LEA",
      notFound: true,
      saved: 0,
      unmatched: [],
    });
    expect(saved).toEqual([]);
  });
});
