import { ok } from "@/shared/kernel";
import { imageUrl } from "../domain/images";
import type { FaceImageUris } from "../domain/types";
import type { CardsDependencies, ImageFace, ImageKey, WarmableImageSource } from "./ports";

const DEFAULT_DELAY_MS = 100;

export type WarmCardImagesOptions = Readonly<{
  /** Maximum number of uncached images to fetch in this pass; omit to warm everything. */
  limit?: number;
  /** Checked between images so a shutting-down worker stops promptly. */
  isStopping?: () => boolean;
  /** Polite pause between consecutive Scryfall fetches, in milliseconds (default 100ms). */
  delayMs?: number;
}>;

export type WarmCardImagesSummary = Readonly<{
  checked: number;
  downloaded: number;
  skipped: number;
  failed: number;
}>;

type FaceTarget = Readonly<{
  face: ImageFace;
  uris: FaceImageUris;
}>;

function faceTargetsFor(source: WarmableImageSource): FaceTarget[] {
  const targets: FaceTarget[] = [{ face: "front", uris: source.images.front }];
  if (source.images.back !== null) {
    targets.push({ face: "back", uris: source.images.back });
  }
  return targets;
}

/** Pre-populates the disk cache with small card images for enabled sets, newest set first. */
export function makeWarmCardImages(dependencies: CardsDependencies) {
  const { unitOfWork, images, imageFetcher, logger } = dependencies;
  const sleep = dependencies.sleep ?? (async () => {});

  async function warmCardImages(
    options: WarmCardImagesOptions = {},
  ): Promise<WarmCardImagesSummary> {
    const limit = options.limit;
    if (limit !== undefined && limit <= 0) {
      return { checked: 0, downloaded: 0, skipped: 0, failed: 0 };
    }
    const isStopping = options.isStopping ?? (() => false);
    const delayMs = options.delayMs ?? DEFAULT_DELAY_MS;

    const sourcesResult = await unitOfWork.run<WarmableImageSource[], never>(async ({ catalog }) =>
      ok(await catalog.enabledImageSources()),
    );
    const sources = sourcesResult.ok ? sourcesResult.value : [];

    let checked = 0;
    let downloaded = 0;
    let skipped = 0;
    let failed = 0;
    let attempted = 0;
    let firstFailure: unknown = null;

    outer: for (const source of sources) {
      for (const target of faceTargetsFor(source)) {
        if (isStopping()) break outer;
        if (limit !== undefined && attempted >= limit) break outer;

        const key: ImageKey = {
          size: "small",
          scryfallId: source.scryfallId,
          face: target.face,
        };
        if (await images.has(key)) {
          checked += 1;
          skipped += 1;
          continue;
        }

        if (attempted > 0 && delayMs > 0) {
          await sleep(delayMs);
          if (isStopping()) break outer;
        }

        checked += 1;
        attempted += 1;
        try {
          const bytes = await imageFetcher.fetch(imageUrl(target.uris, "small"));
          await images.put(key, bytes);
          downloaded += 1;
        } catch (error) {
          failed += 1;
          firstFailure ??= error;
        }
      }
    }

    // One line for the whole pass, with the first failure as the example (doc 78, §11).
    if (failed > 0) {
      logger.warn("card images failed to warm", {
        failures: failed,
        error: firstFailure,
      });
    }

    const summary: WarmCardImagesSummary = { checked, downloaded, skipped, failed };
    return summary;
  }

  return { warmCardImages };
}
