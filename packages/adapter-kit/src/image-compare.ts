/**
 * Image comparison for UI adapters. Stele never compares pixels; an adapter decides `matched` or
 * `mismatched` for one capture, here by the judgement the Coloc pilot settled on.
 *
 * Both images are flattened onto white and placed top-left on a canvas as large as the larger of
 * the two, so a size difference counts as mismatched pixels rather than stretching either image.
 * pixelmatch then compares them perceptually (YIQ colour distance, with anti-aliased pixels ignored).
 * The ratio is taken over the content area, the pixels that are not background in either image,
 * so a small component on a large canvas, or a screen on a large page colour, cannot pass because
 * most of the canvas is empty. A capture
 * matches when that ratio is at most the member's tolerance.
 *
 * The per-pixel threshold is 0.05 (pixelmatch's default is 0.1, which lets pale greys pass for white).
 * A component also fails when its rendered size is off the design's by more than 10 % and 4 px in
 * either dimension (`sizeMismatch`): a button that is a different shape is not the same button even
 * when most of its pixels agree.
 *
 * Tolerances:
 * - `COMPONENT_TOLERANCE` (4 %) for a design-system component rendered by its story: text
 *   rasterisation and anti-aliasing differ between Figma and Chromium even when a component is right.
 * - `SCREEN_TOLERANCE` (8 %) for a whole screen: real data (names, amounts, dates) never equals the
 *   design's placeholder copy, so a screen gets more room; layout, colour and component changes
 *   exceed it. A screen must also keep `SCREEN_STRUCTURE_TOLERANCE` (35 %): the pixel ratio misses
 *   pale surfaces (a white header on a grey page), which the edge comparison sees.
 */

import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

export const PIXEL_THRESHOLD = 0.05;
export const COMPONENT_TOLERANCE = 0.04;
export const SCREEN_TOLERANCE = 0.08;
/** The share of unmatched edges a screen may have besides its pixel tolerance (structureMismatch). */
export const SCREEN_STRUCTURE_TOLERANCE = 0.35;
/** A channel difference up to this still counts as background. */
const BLANK = 6;

export interface Comparison {
  width: number;
  height: number;
  expected: { width: number; height: number };
  actual: { width: number; height: number };
  mismatchedPixels: number;
  /** Pixels that are not background in either image. */
  contentPixels: number;
  /** Mismatched pixels over the content area, 0–1. */
  ratio: number;
  diff: Buffer;
}

function flattenOnto(canvas: PNG, image: PNG): void {
  canvas.data.fill(255);
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const from = (y * image.width + x) * 4;
      const to = (y * canvas.width + x) * 4;
      const alpha = (image.data[from + 3] ?? 255) / 255;
      for (let channel = 0; channel < 3; channel += 1) {
        canvas.data[to + channel] = Math.round(
          (image.data[from + channel] ?? 0) * alpha + 255 * (1 - alpha),
        );
      }
      canvas.data[to + 3] = 255;
    }
  }
}

/** The most frequent colour of an image, as the background a screen sits on. */
function dominantColour(data: Uint8Array): [number, number, number] {
  const counts = new Map<number, number>();
  for (let index = 0; index < data.length; index += 16) {
    const key = ((data[index] ?? 0) << 16) | ((data[index + 1] ?? 0) << 8) | (data[index + 2] ?? 0);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best = 0xffffff;
  let most = -1;
  for (const [key, count] of counts) {
    if (count > most) [best, most] = [key, count];
  }
  return [(best >> 16) & 255, (best >> 8) & 255, best & 255];
}

/**
 * `background` says what counts as empty: `white` for a component, which Figma renders on
 * transparency; `dominant` for a screen, whose page colour is the design's most frequent colour.
 */
export function comparePngs(
  expectedPng: Buffer,
  actualPng: Buffer,
  {
    threshold = PIXEL_THRESHOLD,
    background = 'white',
  }: { threshold?: number; background?: 'white' | 'dominant' } = {},
): Comparison {
  const expected = PNG.sync.read(expectedPng);
  const actual = PNG.sync.read(actualPng);
  const width = Math.max(expected.width, actual.width);
  const height = Math.max(expected.height, actual.height);
  const left = new PNG({ width, height });
  const right = new PNG({ width, height });
  flattenOnto(left, expected);
  flattenOnto(right, actual);
  const diff = new PNG({ width, height });
  const mismatchedPixels = pixelmatch(left.data, right.data, diff.data, width, height, {
    threshold,
    includeAA: false,
    alpha: 0.2,
  });
  // One background for both images, the design's: a screen repainted in another colour is content.
  const empty: [number, number, number] =
    background === 'dominant' ? dominantColour(left.data) : [255, 255, 255];
  let contentPixels = 0;
  for (let index = 0; index < left.data.length; index += 4) {
    const content = [left.data, right.data].some((image) =>
      [0, 1, 2].some(
        (channel) => Math.abs((image[index + channel] ?? 255) - (empty[channel] ?? 255)) > BLANK,
      ),
    );
    if (content) contentPixels += 1;
  }
  return {
    width,
    height,
    expected: { width: expected.width, height: expected.height },
    actual: { width: actual.width, height: actual.height },
    mismatchedPixels,
    contentPixels,
    ratio: contentPixels === 0 ? 0 : Math.min(1, mismatchedPixels / contentPixels),
    diff: PNG.sync.write(diff),
  };
}

/** The dimension whose size differs from the design's by more than 10 % and 4 px, or undefined. */
export function sizeMismatch(
  comparison: Pick<Comparison, 'expected' | 'actual'>,
): string | undefined {
  for (const dimension of ['width', 'height'] as const) {
    const expected = comparison.expected[dimension];
    const delta = Math.abs(comparison.actual[dimension] - expected);
    if (delta > 4 && delta > expected * 0.1) return dimension;
  }
  return undefined;
}

// @implements req.adapterkit.2f9ae6994c24 The tolerances, the size rule, and the edge rule
export function judge(
  comparison: Pick<Comparison, 'ratio' | 'expected' | 'actual'>,
  tolerance: number,
  options: { checkSize?: boolean; structure?: number; structureTolerance?: number } = {},
): 'matched' | 'mismatched' {
  if (options.checkSize && sizeMismatch(comparison)) return 'mismatched';
  if (options.structure !== undefined && options.structure > (options.structureTolerance ?? 1))
    return 'mismatched';
  return comparison.ratio <= tolerance ? 'matched' : 'mismatched';
}

/**
 * Crops the rows and columns around an image that have the colour of its top-left pixel, as the
 * background a story renders on; an image that is all background is returned unchanged.
 */
export function trimUniformBorder(png: Buffer, tolerance = 2): Buffer {
  const image = PNG.sync.read(png);
  const { width, height, data } = image;
  const background = [data[0] ?? 0, data[1] ?? 0, data[2] ?? 0, data[3] ?? 0];
  const blank = (x: number, y: number) => {
    const index = (y * width + x) * 4;
    return background.every(
      (value, channel) => Math.abs((data[index + channel] ?? 0) - value) <= tolerance,
    );
  };
  let top = 0;
  let bottom = height - 1;
  let left = 0;
  let right = width - 1;
  const rowBlank = (y: number) => {
    for (let x = 0; x < width; x += 1) if (!blank(x, y)) return false;
    return true;
  };
  const columnBlank = (x: number) => {
    for (let y = top; y <= bottom; y += 1) if (!blank(x, y)) return false;
    return true;
  };
  while (top <= bottom && rowBlank(top)) top += 1;
  if (top > bottom) return png;
  while (rowBlank(bottom)) bottom -= 1;
  while (columnBlank(left)) left += 1;
  while (columnBlank(right)) right -= 1;
  const cropped = new PNG({ width: right - left + 1, height: bottom - top + 1 });
  PNG.bitblt(image, cropped, left, top, cropped.width, cropped.height, 0, 0);
  return PNG.sync.write(cropped);
}

/** Edge map of a flattened image: luminance gradient (Sobel) above `strength`, low enough that a white card on the #f5f6f7 page is an edge. */
function edges(image: PNG, strength = 24): Uint8Array {
  const { width, height, data } = image;
  const luminance = new Float32Array(width * height);
  for (let index = 0; index < width * height; index += 1) {
    luminance[index] =
      0.299 * (data[index * 4] ?? 0) +
      0.587 * (data[index * 4 + 1] ?? 0) +
      0.114 * (data[index * 4 + 2] ?? 0);
  }
  const map = new Uint8Array(width * height);
  const at = (x: number, y: number) => luminance[y * width + x] ?? 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const gx =
        at(x + 1, y - 1) +
        2 * at(x + 1, y) +
        at(x + 1, y + 1) -
        at(x - 1, y - 1) -
        2 * at(x - 1, y) -
        at(x - 1, y + 1);
      const gy =
        at(x - 1, y + 1) +
        2 * at(x, y + 1) +
        at(x + 1, y + 1) -
        at(x - 1, y - 1) -
        2 * at(x, y - 1) -
        at(x + 1, y - 1);
      if (Math.hypot(gx, gy) > strength) map[y * width + x] = 1;
    }
  }
  return map;
}

/** The map grown by `radius` pixels in every direction (separable box dilation). */
function dilate(map: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const horizontal = new Uint8Array(map.length);
  for (let y = 0; y < height; y += 1) {
    let run = 0;
    for (let x = 0; x < width + radius; x += 1) {
      if (x < width && map[y * width + x]) run = 2 * radius + 1;
      if (run > 0) {
        for (let fill = Math.max(0, x - radius); fill <= Math.min(width - 1, x); fill += 1) {
          if (x - fill <= radius) horizontal[y * width + fill] = 1;
        }
        run -= 1;
      }
    }
  }
  const grown = new Uint8Array(map.length);
  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) {
      if (!horizontal[y * width + x]) continue;
      for (
        let fill = Math.max(0, y - radius);
        fill <= Math.min(height - 1, y + radius);
        fill += 1
      ) {
        grown[fill * width + x] = 1;
      }
    }
  }
  return grown;
}

/**
 * How differently two images are structured: the share of edges (outlines of boxes, text and icons)
 * in either image with no edge of the other within `radius` pixels, 0–1. Unlike the pixel ratio it
 * sees a white card on a grey page, and it forgives a shift of a few pixels.
 */
export function structureMismatch(expectedPng: Buffer, actualPng: Buffer, radius = 3): number {
  const expected = PNG.sync.read(expectedPng);
  const actual = PNG.sync.read(actualPng);
  const width = Math.max(expected.width, actual.width);
  const height = Math.max(expected.height, actual.height);
  const left = new PNG({ width, height });
  const right = new PNG({ width, height });
  flattenOnto(left, expected);
  flattenOnto(right, actual);
  const a = edges(left);
  const b = edges(right);
  const grownA = dilate(a, width, height, radius);
  const grownB = dilate(b, width, height, radius);
  let total = 0;
  let unmatched = 0;
  for (let index = 0; index < a.length; index += 1) {
    if (a[index]) {
      total += 1;
      if (!grownB[index]) unmatched += 1;
    }
    if (b[index]) {
      total += 1;
      if (!grownA[index]) unmatched += 1;
    }
  }
  return total === 0 ? 0 : unmatched / total;
}
