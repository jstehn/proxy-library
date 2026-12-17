import { describe, expect, it, vi } from "vitest";
import type { UnitOfWork } from "@/shared/kernel";
import { fixedClock } from "@/shared/kernel/testing";
import type { CardsDependencies, CardsServices, CatalogRepository } from "./ports";
import { dailyPriceCutoffDay, makePrunePriceSnapshots } from "./prune-prices";

describe("dailyPriceCutoffDay", () => {
  it("computes the UTC YYYY-MM-DD date 90 days before now by default", () => {
    expect(dailyPriceCutoffDay(new Date("2026-12-16T12:00:00Z"))).toBe("2026-09-17");
  });
});

describe("makePrunePriceSnapshots", () => {
  it("delegates the computed cutoff day to catalog.pruneOldPriceSnapshots", async () => {
    const pruneOldPriceSnapshots = vi.fn(async () => 4200);
    const unitOfWork: UnitOfWork<CardsServices> = {
      async run(work) {
        return work({
          catalog: { pruneOldPriceSnapshots } as unknown as CatalogRepository,
        } as unknown as CardsServices);
      },
    };
    const { prunePriceSnapshots } = makePrunePriceSnapshots({
      unitOfWork,
      clock: fixedClock(new Date("2026-12-16T12:00:00Z")),
    } as unknown as CardsDependencies);

    const pruned = await prunePriceSnapshots();

    expect(pruned).toBe(4200);
    expect(pruneOldPriceSnapshots).toHaveBeenCalledWith("2026-09-17");
  });
});
