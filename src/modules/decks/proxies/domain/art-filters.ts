// Image filters: the art filters of playtest proxies (design doc 22, section 3.2) and the
// sharpening of printed scans. Pure functions on pixels, so each can be tested on a tiny made-up image; decoding and encoding JPEGs is infrastructure's job.

/** A colour image, four bytes per pixel (red, green, blue, alpha), row by row from the top. */
export type Pixels = Readonly<{ width: number; height: number; data: Uint8ClampedArray }>;

/** A greyscale image, one byte per pixel (0 black, 255 white). */
export type GrayPixels = Readonly<{ width: number; height: number; data: Uint8ClampedArray }>;

/**
 * The middle of the image with this width-to-height ratio, the way CSS's `object-fit: cover`
 * fills a box: what doesn't fit is cut off equally from both sides.
 */
export function cropToAspect(image: Pixels, aspect: number): Pixels {
  const { width, height } = image;
  const croppedWidth = Math.min(width, Math.max(1, Math.round(height * aspect)));
  const croppedHeight = Math.min(height, Math.max(1, Math.round(width / aspect)));
  const left = Math.floor((width - croppedWidth) / 2);
  const top = Math.floor((height - croppedHeight) / 2);
  const data = new Uint8ClampedArray(croppedWidth * croppedHeight * 4);
  for (let row = 0; row < croppedHeight; row++) {
    const from = ((top + row) * width + left) * 4;
    data.set(image.data.subarray(from, from + croppedWidth * 4), row * croppedWidth * 4);
  }
  return { width: croppedWidth, height: croppedHeight, data };
}

/** How bright each pixel looks (ITU-R BT.601 luma: green looks brightest, blue darkest). */
export function grayscale(image: Pixels): GrayPixels {
  const data = new Uint8ClampedArray(image.width * image.height);
  for (let index = 0; index < data.length; index++) {
    const red = image.data[index * 4] ?? 0;
    const green = image.data[index * 4 + 1] ?? 0;
    const blue = image.data[index * 4 + 2] ?? 0;
    data[index] = 0.299 * red + 0.587 * green + 0.114 * blue;
  }
  return { width: image.width, height: image.height, data };
}

/** A pixel's value, with coordinates outside the image taken from the nearest edge. */
function at(image: GrayPixels, x: number, y: number): number {
  const column = Math.min(image.width - 1, Math.max(0, x));
  const row = Math.min(image.height - 1, Math.max(0, y));
  return image.data[row * image.width + column] ?? 0;
}

/** Each pixel replaced by the average of the 3 × 3 square around it: smooths JPEG speckle. */
function blur(image: GrayPixels): GrayPixels {
  const data = new Uint8ClampedArray(image.data.length);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) sum += at(image, x + dx, y + dy);
      data[y * image.width + x] = sum / 9;
    }
  }
  return { width: image.width, height: image.height, data };
}

/** Edge strengths below this are dropped (paper texture, soft shading); fixed (decision 3). */
const EDGE_THRESHOLD = 40;
/** Edge strengths above this print solid black. */
const EDGE_FULL = 220;

/**
 * Line art from a picture with the Sobel filter: dark lines where brightness changes sharply,
 * white everywhere else. Two 3 × 3 kernels measure how fast brightness changes across (gx) and
 * down (gy) each pixel; the edge strength is the length of that change, √(gx² + gy²).
 */
export function sobelEdges(image: Pixels): GrayPixels {
  const gray = blur(grayscale(image));
  const data = new Uint8ClampedArray(gray.data.length);
  for (let y = 0; y < gray.height; y++) {
    for (let x = 0; x < gray.width; x++) {
      const topLeft = at(gray, x - 1, y - 1);
      const top = at(gray, x, y - 1);
      const topRight = at(gray, x + 1, y - 1);
      const left = at(gray, x - 1, y);
      const right = at(gray, x + 1, y);
      const bottomLeft = at(gray, x - 1, y + 1);
      const bottom = at(gray, x, y + 1);
      const bottomRight = at(gray, x + 1, y + 1);
      // [-1 0 1; -2 0 2; -1 0 1] and its transpose.
      const across = topRight + 2 * right + bottomRight - (topLeft + 2 * left + bottomLeft);
      const down = bottomLeft + 2 * bottom + bottomRight - (topLeft + 2 * top + topRight);
      const strength = Math.hypot(across, down);
      const darkness = (strength - EDGE_THRESHOLD) / (EDGE_FULL - EDGE_THRESHOLD);
      data[y * gray.width + x] = 255 - 255 * Math.min(1, Math.max(0, darkness));
    }
  }
  return { width: gray.width, height: gray.height, data };
}

/** How much of the lost detail is added back; higher is crisper but starts to ring at edges. */
const SHARPEN_AMOUNT = 1;
/**
 * A 9-wide Gaussian blur's weights along one axis (they add up to 256). Wider than the smallest
 * blur on purpose: a 3-wide one only picks out detail about a pixel across, under 0.1 mm on a
 * printed card, too fine to see (compared on scans, 2026-11-30).
 */
const GAUSSIAN = [1, 8, 28, 56, 70, 56, 28, 8, 1] as const;
const REACH = (GAUSSIAN.length - 1) / 2;
const GAUSSIAN_TOTAL = 256;

/**
 * Every pixel averaged with its neighbours along one direction, `stepX` across and `stepY` down.
 * Outside the image, the nearest edge pixel counts.
 */
function blurAlong(
  values: Float32Array,
  width: number,
  height: number,
  stepX: 0 | 1,
  stepY: 0 | 1,
): Float32Array {
  const blurred = new Float32Array(values.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let channel = 0; channel < 3; channel++) {
        let sum = 0;
        for (let offset = -REACH; offset <= REACH; offset++) {
          const column = Math.min(width - 1, Math.max(0, x + offset * stepX));
          const row = Math.min(height - 1, Math.max(0, y + offset * stepY));
          const weight = GAUSSIAN[offset + REACH] ?? 0;
          sum += weight * (values[(row * width + column) * 4 + channel] ?? 0);
        }
        blurred[(y * width + x) * 4 + channel] = sum / GAUSSIAN_TOTAL;
      }
    }
  }
  return blurred;
}

/**
 * A sharper copy of a picture (an unsharp mask), for scans that print soft. Blurring removes fine
 * detail, so `original − blurred` is that detail; adding some of it back makes edges crisper.
 * Flat areas have no difference and stay as they are. Each colour is filtered on its own.
 */
export function unsharpMask(image: Pixels): Pixels {
  const { width, height } = image;
  // A Gaussian blur is the same as blurring across, then down: 9 + 9 reads a pixel, not 81.
  const across = blurAlong(Float32Array.from(image.data), width, height, 1, 0);
  const blurred = blurAlong(across, width, height, 0, 1);
  const data = new Uint8ClampedArray(image.data);
  for (let index = 0; index < data.length; index++) {
    if (index % 4 === 3) continue; // transparency stays as it is
    const original = image.data[index] ?? 0;
    // The clamped array keeps the result within 0-255.
    data[index] = original + SHARPEN_AMOUNT * (original - (blurred[index] ?? 0));
  }
  return { width, height, data };
}
