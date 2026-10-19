// Paper's screenshot as the expected image. `get_screenshot` answers only
// JPEG, so the adapter asks for scale 2, decodes it, and averages each 2×2
// block into one pixel (a box filter, the same on every machine). The result
// is a PNG at the node's size that the kit's comparison can judge. Paper caps
// its screenshots at 2000 pixels wide, so a node wider than half of that, such
// as a 1920-wide TV screen, is taken at scale 1 and used as it is. A capped
// image or another format cannot be judged.
import { decode } from "jpeg-js";
import { PNG } from "pngjs";

/** The scale the adapter asks Paper to screenshot at; the box filter divides it out again. */
export const SCREENSHOT_SCALE = 2;

/** The widest screenshot Paper returns; a wider one comes back capped. */
export const PAPER_SCREENSHOT_LIMIT = 2000;

/** The scale to take a node at: `SCREENSHOT_SCALE` when Paper returns it whole, otherwise 1. */
export function screenshotScale(node: { width: number }): number {
  return node.width * SCREENSHOT_SCALE <= PAPER_SCREENSHOT_LIMIT ? SCREENSHOT_SCALE : 1;
}

/** A screenshot Paper capped below the size asked for. */
export class CappedScreenshotError extends Error {}

/**
 * Downscales an RGBA image by an integer factor, averaging each block and
 * rounding half up. Trailing rows or columns that do not fill a block are
 * dropped.
 */
export function boxDownscale(image: { width: number; height: number; data: Uint8Array }, factor: number): { width: number; height: number; data: Uint8Array } {
  const width = Math.floor(image.width / factor);
  const height = Math.floor(image.height / factor);
  const data = new Uint8Array(width * height * 4);
  const area = factor * factor;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      for (let channel = 0; channel < 4; channel += 1) {
        let sum = 0;
        for (let dy = 0; dy < factor; dy += 1) {
          for (let dx = 0; dx < factor; dx += 1) {
            sum += image.data[((y * factor + dy) * image.width + (x * factor + dx)) * 4 + channel] ?? 0;
          }
        }
        data[(y * width + x) * 4 + channel] = Math.floor(sum / area + 0.5);
      }
    }
  }
  return { width, height, data };
}

/**
 * Paper's JPEG screenshot of a node at `scale`, as a PNG at the node's size.
 * It throws when the answer is not a JPEG, or, as a `CappedScreenshotError`,
 * when its decoded size is not the scaled node's, because Paper capped it.
 */
export function expectedPng(shot: { data: Buffer; mimeType: string }, node: { id: string; width: number; height: number }, scale = SCREENSHOT_SCALE): Buffer {
  const jpeg = shot.data[0] === 0xff && shot.data[1] === 0xd8 && shot.data[2] === 0xff;
  if (shot.mimeType !== "image/jpeg" || !jpeg) {
    throw new Error(`Paper answered the screenshot of ${node.id} as ${shot.mimeType}, not the JPEG it answers; it cannot be judged`);
  }
  const decoded = decode(shot.data, { useTArray: true, formatAsRGBA: true });
  const wanted = { width: Math.round(node.width * scale), height: Math.round(node.height * scale) };
  if (Math.abs(decoded.width - wanted.width) > 1 || Math.abs(decoded.height - wanted.height) > 1) {
    throw new CappedScreenshotError(
      `Paper's screenshot of ${node.id} at scale ${String(scale)} is ${String(decoded.width)}×${String(decoded.height)}, not ${String(wanted.width)}×${String(wanted.height)}; Paper capped it`,
    );
  }
  const scaled = boxDownscale(decoded, scale);
  const png = new PNG({ width: scaled.width, height: scaled.height });
  png.data.set(scaled.data);
  return PNG.sync.write(png);
}
