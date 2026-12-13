import { describe, expect, it, vi } from "vitest";
import type { Logger } from "@/shared/kernel";
import { fixedClock, inMemoryUnitOfWork } from "@/shared/kernel/testing";
import { fakeImageFetcher, inMemoryImageStore } from "../testing/fakes";
import type {
  CardsDependencies,
  CardsServices,
  CatalogRepository,
  ImageFetcher,
  Sleep,
  WarmableImageSource,
} from "./ports";
import { makeWarmCardImages } from "./warm-images";

function makeSource(scryfallId: string, options?: { doubleFaced?: boolean }): WarmableImageSource {
  return {
    scryfallId,
    images: {
      front: {
        small: `https://cards.scryfall.io/small/${scryfallId}-front.jpg`,
        normal: `https://cards.scryfall.io/normal/${scryfallId}-front.jpg`,
        large: `https://cards.scryfall.io/large/${scryfallId}-front.jpg`,
      },
      back: options?.doubleFaced
        ? {
            small: `https://cards.scryfall.io/small/${scryfallId}-back.jpg`,
            normal: `https://cards.scryfall.io/normal/${scryfallId}-back.jpg`,
            large: `https://cards.scryfall.io/large/${scryfallId}-back.jpg`,
          }
        : null,
    },
  };
}

function makeLogger() {
  const warnings: Array<{ message: string; fields?: Record<string, unknown> }> = [];
  const logger: Logger = {
    debug: () => undefined,
    info: () => undefined,
    warn: (message, fields) => warnings.push({ message, fields }),
    error: () => undefined,
    with: () => logger,
  };
  return { logger, warnings };
}

function setup(options: {
  sources: WarmableImageSource[];
  imageFetcher?: ImageFetcher;
  sleep?: Sleep;
}) {
  const images = inMemoryImageStore();
  const getSpy = vi.spyOn(images, "get");
  const hasSpy = vi.spyOn(images, "has");
  const defaultFetcher = fakeImageFetcher();
  const imageFetcher = options.imageFetcher ?? defaultFetcher;
  const waits: number[] = [];
  const sleep: Sleep =
    options.sleep ??
    (async (milliseconds) => {
      waits.push(milliseconds);
    });
  const { logger, warnings } = makeLogger();
  const enabledImageSources = vi.fn(async () => options.sources);
  const services = {
    catalog: { enabledImageSources } as unknown as CatalogRepository,
  } as unknown as CardsServices;

  const dependencies = {
    unitOfWork: inMemoryUnitOfWork(services),
    images,
    imageFetcher,
    clock: fixedClock(new Date("2026-12-13T00:00:00Z")),
    sleep,
    logger,
  } as unknown as CardsDependencies;

  const { warmCardImages } = makeWarmCardImages(dependencies);
  return {
    warmCardImages,
    images,
    getSpy,
    hasSpy,
    fetched: defaultFetcher.fetched,
    waits,
    warnings,
    enabledImageSources,
  };
}

describe("makeWarmCardImages", () => {
  it("warms small front and back images via has() without reading cached bytes", async () => {
    const { warmCardImages, images, getSpy, hasSpy, fetched, waits, warnings } = setup({
      sources: [makeSource("single-1"), makeSource("dfc-1", { doubleFaced: true })],
    });

    const summary = await warmCardImages();

    expect(summary).toEqual({ checked: 3, downloaded: 3, skipped: 0, failed: 0 });
    expect(hasSpy).toHaveBeenCalledTimes(3);
    expect(getSpy).not.toHaveBeenCalled();
    expect(fetched).toEqual([
      "https://cards.scryfall.io/small/single-1-front.jpg",
      "https://cards.scryfall.io/small/dfc-1-front.jpg",
      "https://cards.scryfall.io/small/dfc-1-back.jpg",
    ]);
    expect(await images.has({ size: "small", scryfallId: "single-1", face: "front" })).toBe(true);
    expect(await images.has({ size: "small", scryfallId: "dfc-1", face: "front" })).toBe(true);
    expect(await images.has({ size: "small", scryfallId: "dfc-1", face: "back" })).toBe(true);
    // Polite 100ms pause between consecutive fetches (3 fetches -> 2 pauses).
    expect(waits).toEqual([100, 100]);
    expect(warnings).toEqual([]);
  });

  it("skips already-cached images without fetching or sleeping", async () => {
    const { warmCardImages, images, fetched, waits } = setup({
      sources: [makeSource("cached-1"), makeSource("dfc-partial", { doubleFaced: true })],
    });
    await images.put({ size: "small", scryfallId: "cached-1", face: "front" }, new Uint8Array([1]));
    await images.put(
      { size: "small", scryfallId: "dfc-partial", face: "front" },
      new Uint8Array([2]),
    );

    const summary = await warmCardImages();

    expect(summary).toEqual({ checked: 3, downloaded: 1, skipped: 2, failed: 0 });
    expect(fetched).toEqual(["https://cards.scryfall.io/small/dfc-partial-back.jpg"]);
    expect(waits).toEqual([]);
  });

  it("bounds uncached fetch attempts by limit while skipping cached entries", async () => {
    const { warmCardImages, images, fetched, waits } = setup({
      sources: [
        makeSource("cached-1"),
        makeSource("cold-1"),
        makeSource("cold-2"),
        makeSource("cold-3"),
      ],
    });
    await images.put({ size: "small", scryfallId: "cached-1", face: "front" }, new Uint8Array([1]));

    const summary = await warmCardImages({ limit: 2, delayMs: 50 });

    expect(summary).toEqual({ checked: 3, downloaded: 2, skipped: 1, failed: 0 });
    expect(fetched).toEqual([
      "https://cards.scryfall.io/small/cold-1-front.jpg",
      "https://cards.scryfall.io/small/cold-2-front.jpg",
    ]);
    expect(waits).toEqual([50]);
  });

  it("returns zeros without querying when limit is 0", async () => {
    const { warmCardImages, enabledImageSources } = setup({
      sources: [makeSource("cold-1")],
    });

    const summary = await warmCardImages({ limit: 0 });

    expect(summary).toEqual({ checked: 0, downloaded: 0, skipped: 0, failed: 0 });
    expect(enabledImageSources).not.toHaveBeenCalled();
  });

  it("stops promptly when isStopping becomes true during warming", async () => {
    let stopping = false;
    const { warmCardImages, fetched } = setup({
      sources: [makeSource("cold-1"), makeSource("cold-2"), makeSource("cold-3")],
      sleep: async () => {
        stopping = true;
      },
    });

    const summary = await warmCardImages({ isStopping: () => stopping });

    expect(summary).toEqual({ checked: 1, downloaded: 1, skipped: 0, failed: 0 });
    expect(fetched).toEqual(["https://cards.scryfall.io/small/cold-1-front.jpg"]);
  });

  it("swallows individual fetch failures and logs one summary warning", async () => {
    const firstError = new Error("scryfall 503");
    const fetchSpy = vi
      .fn<ImageFetcher["fetch"]>()
      .mockRejectedValueOnce(firstError)
      .mockResolvedValueOnce(new Uint8Array([9, 9]))
      .mockRejectedValueOnce(new Error("scryfall 404"));
    const { warmCardImages, images, warnings } = setup({
      sources: [makeSource("bad-1"), makeSource("good-1"), makeSource("bad-2")],
      imageFetcher: { fetch: fetchSpy },
    });

    const summary = await warmCardImages();

    expect(summary).toEqual({ checked: 3, downloaded: 1, skipped: 0, failed: 2 });
    expect(await images.has({ size: "small", scryfallId: "good-1", face: "front" })).toBe(true);
    expect(await images.has({ size: "small", scryfallId: "bad-1", face: "front" })).toBe(false);
    expect(warnings).toEqual([
      {
        message: "card images failed to warm",
        fields: { failures: 2, error: firstError },
      },
    ]);
  });
});
