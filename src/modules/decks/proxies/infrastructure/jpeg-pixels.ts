import jpeg from "jpeg-js";
import type { Pixels } from "../domain/art-filters";

// JPEG files to and from pixels, for the image filters (domain/art-filters.ts).

/** Quality of re-encoded colour images: high, since they're printed. */
const JPEG_QUALITY = 90;

/** The image's pixels, or null when the file is damaged. */
export function decodeJpeg(bytes: Uint8Array): Pixels | null {
  try {
    const decoded = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });
    return {
      width: decoded.width,
      height: decoded.height,
      data: new Uint8ClampedArray(decoded.data),
    };
  } catch {
    return null;
  }
}

export function encodeJpeg(image: Pixels): Uint8Array {
  return new Uint8Array(jpeg.encode({ ...image, data: image.data }, JPEG_QUALITY).data);
}
