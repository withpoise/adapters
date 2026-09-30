// How a member's design is resolved per planned variant, for any provider:
// a node of its own, a reason it needs none (and the design that serves it
// instead), or a missing design. Stele captures every listed variant, so the
// adapter lists them all and decides what each capture is judged against.
import { PNG } from "pngjs";
import { type UiThumbnail, writeMedia } from "./ui-contract.ts";

/** One planned variant of a member, as its mapping and design resolve it. */
export type VariantDesign =
  | { variant: string; state: "present"; node: string }
  | { variant: string; state: "not-applicable"; reason: string; servedBy?: string }
  | { variant: string; state: "missing" };

/**
 * Resolves each planned variant of a member: its node (`nodes[variant]`, else
 * `nodes["*"]`), else a not-applicable reason with the node of the first
 * planned variant that has one, else a missing design. A node and a reason
 * for the same variant are refused.
 *
 * @implements req.designcoveragedata.3785b7237b9a
 */
export function planVariants(
  member: string,
  planned: readonly string[],
  nodes: Readonly<Record<string, string>>,
  notApplicable: Readonly<Record<string, string>> = {},
): VariantDesign[] {
  const nodeOf = (variant: string): string | undefined => nodes[variant] ?? nodes["*"];
  const serving = planned.map(nodeOf).find((node) => node !== undefined);
  return planned.map((variant): VariantDesign => {
    const node = nodeOf(variant);
    const reason = notApplicable[variant];
    if (node !== undefined && reason !== undefined && nodes[variant] !== undefined) {
      throw new Error(`member ${member} names both a design and a reason it needs none for variant ${variant}`);
    }
    if (reason !== undefined) {
      return serving === undefined ? { variant, state: "not-applicable", reason } : { variant, state: "not-applicable", reason, servedBy: serving };
    }
    return node === undefined ? { variant, state: "missing" } : { variant, state: "present", node };
  });
}

/** The reason a capture of a variant without a design reports as `unavailable`. */
export function missingDesignReason(provider: string, variant: string): string {
  return `no ${provider} design for variant ${variant}`;
}

/** The node a capture of `variant` is judged against, or why there is none. */
export function designToJudge(member: string, provider: string, design: VariantDesign | undefined): { node: string } | { unavailable: string } {
  if (design === undefined) {
    throw new Error(`member ${member} does not plan this variant`);
  }
  if (design.state === "present") {
    return { node: design.node };
  }
  if (design.state === "not-applicable") {
    if (design.servedBy === undefined) {
      throw new Error(`member ${member} has no ${provider} design in any variant to judge variant ${design.variant} against`);
    }
    return { node: design.servedBy };
  }
  return { unavailable: missingDesignReason(provider, design.variant) };
}

/**
 * Downscales an RGBA image by an integer factor, averaging each block and
 * rounding half up. Trailing rows or columns that do not fill a block are
 * dropped.
 */
export function boxDownscale(image: { width: number; height: number; data: Uint8Array }, factor: number): { width: number; height: number; data: Uint8Array } {
  const width = Math.max(1, Math.floor(image.width / factor));
  const height = Math.max(1, Math.floor(image.height / factor));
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

/** An RGBA image reduced with the box filter until it is at most `maxWidth` wide, as a PNG. */
export function thumbnailPng(image: { width: number; height: number; data: Uint8Array }, maxWidth: number): Buffer {
  const factor = Math.max(1, Math.ceil(image.width / maxWidth));
  const reduced = factor === 1 ? image : boxDownscale(image, factor);
  const png = new PNG({ width: reduced.width, height: reduced.height });
  png.data.set(reduced.data);
  return PNG.sync.write(png);
}

/** A PNG reduced with the box filter until it is at most `maxWidth` wide. */
export function thumbnailFromPng(content: Buffer, maxWidth: number): Buffer {
  const decoded = PNG.sync.read(content);
  return decoded.width <= maxWidth ? content : thumbnailPng({ width: decoded.width, height: decoded.height, data: decoded.data }, maxWidth);
}

/**
 * Writes a member's thumbnail for one variant under
 * `artifacts/ui/thumbnails/<scope>/`, and returns its reference.
 *
 * @implements req.designcoveragedata.56346c25cd7d
 */
export function writeThumbnail(root: string, scope: string, member: string, variant: string, png: Buffer): UiThumbnail {
  const media = writeMedia(root, `artifacts/ui/thumbnails/${scope}/${member}.${variant}.png`, png, "image/png");
  return { ref: media.ref, digest: media.digest, mediaType: "image/png", bytes: media.bytes, width: media.width ?? 1, height: media.height ?? 1 };
}
