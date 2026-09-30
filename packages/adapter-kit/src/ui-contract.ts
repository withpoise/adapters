// The UI adapter contract: the request Stele writes (UiAdapterRequestV1), the
// inventory an adapter writes on discovery (UiAdapterInventoryV1), and the
// result it writes on capture (UiAdapterResultV1). See fixtures/ui-adapter/v1
// in the Stele package for the JSON Schemas and recorded examples.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/** The exit code Stele reads as "the provider is unavailable", such as a missing token or service. */
export const UNAVAILABLE = 3;

export interface UiEnvironment {
  target?: string;
  theme?: string;
  viewport?: { width: number; height: number; scale?: number };
  device?: string;
  locale?: string;
  fixture?: string;
  platform?: string;
}

export interface UiRequestScope {
  id: string;
  kind: "flow" | "surface-set" | "component-set";
  links: { requirements?: string[]; scenarios?: string[]; behaviorEvidence?: string[] };
  behavior: { id: string; kind: string; title: string }[];
  design: { provider: string; locator: string; selector?: string; digest: string; preview?: string };
  entrypoint: { kind: string; ref: string };
  target?: string;
  variants: { key: string; environment: UiEnvironment }[];
  inventoryDigest?: string;
  inputDigest: string;
  /** Discovery only: where to write this scope's inventory, relative to the project root. */
  inventory?: string;
}

export interface UiRequestCapture {
  id: string;
  scope: string;
  member: string;
  variant: string;
  kind: "render" | "recording" | "accessibility" | "interaction";
  state?: string;
  environment: UiEnvironment;
  designDigest: string;
  inventoryDigest: string;
  inputDigest: string;
}

export interface UiAdapterRequest {
  schemaVersion: 1;
  operation: "discover" | "capture";
  preview?: true;
  change?: string;
  currentSpecs?: true;
  revision: string;
  outputDir?: string;
  result?: string;
  scopes: UiRequestScope[];
  captures?: UiRequestCapture[];
}

/** A display-only image under `artifacts/ui/`, outside the inventory digest. */
export interface UiThumbnail {
  ref: string;
  digest: string;
  mediaType: "image/png" | "image/jpeg" | "image/webp";
  bytes: number;
  width: number;
  height: number;
}

/** The design of one variant of a member: a reference to it, or why the variant needs no design of its own. */
export type UiDesignCell = { locator: string; selector?: string; digest: string; thumbnail?: UiThumbnail } | { notApplicable: string };

export interface UiInventoryMember {
  key: string;
  kind: "checkpoint" | "screen" | "state" | "component" | "story";
  order?: number;
  title: string;
  sourceDigest: string;
  state?: string;
  design?: { ref: string; digest: string };
  implementation?: { ref: string; digest: string };
  variants: Record<string, UiRequestCapture["kind"][]>;
  /** The design of each listed variant; a listed variant without one is a missing design. */
  designs?: Record<string, UiDesignCell>;
}

export interface UiAdapterInventory {
  schemaVersion: 1;
  scope: string;
  provider: string;
  providerVersion: string;
  revision?: string;
  members: UiInventoryMember[];
}

export interface UiMediaRef {
  ref: string;
  digest: string;
  mediaType: "image/png" | "image/jpeg" | "image/webp" | "video/mp4" | "video/webm" | "application/json";
  bytes: number;
  width?: number;
  height?: number;
  durationMs?: number;
  metric?: string;
  value?: string;
}

export interface UiResultEntry {
  capture: string;
  scope: string;
  member: string;
  status: "matched" | "mismatched" | "error" | "unavailable";
  reason?: string;
  inventoryDigest?: string;
  designDigest?: string;
  inputDigest?: string;
  revision?: string;
  environment: UiEnvironment;
  expected?: UiMediaRef;
  actual?: UiMediaRef;
  diff?: UiMediaRef;
  recording?: UiMediaRef;
  accessibility?: UiMediaRef;
  interaction?: UiMediaRef;
}

export interface UiAdapterResult {
  schemaVersion: 1;
  provider: string;
  providerVersion: string;
  generatedAt?: string;
  captures: UiResultEntry[];
}

/** Reads the request Stele passes as `--request <path>` and in STELE_UI_REQUEST. */
export function requestPath(argv: readonly string[], environment: Readonly<Record<string, string | undefined>>): string {
  const index = argv.indexOf("--request");
  const value = index >= 0 ? argv[index + 1] : environment["STELE_UI_REQUEST"];
  if (value === undefined || value === "") {
    throw new Error("usage: <adapter> --request <path to a UiAdapterRequestV1>");
  }
  return value;
}

/**
 * Reads and checks a request: its version, operation, and the outputs each
 * operation needs.
 *
 * @implements req.adapterkit.78ec2e04e8b0 Read the request
 */
export function readUiRequest(root: string, file: string): UiAdapterRequest {
  const request = JSON.parse(readFileSync(path.resolve(root, file), "utf8")) as UiAdapterRequest;
  if (request.schemaVersion !== 1) {
    throw new Error(`UiAdapterRequest schemaVersion ${String(request.schemaVersion)} is not supported`);
  }
  if (request.operation === "discover") {
    for (const scope of request.scopes) {
      if (scope.inventory === undefined) {
        throw new Error(`the discovery request names no inventory path for ${scope.id}`);
      }
    }
  } else if (request.operation === "capture") {
    if (request.outputDir === undefined || request.result === undefined) {
      throw new Error("the capture request names no outputDir or result");
    }
  } else {
    throw new Error(`unknown UiAdapterRequest operation ${String(request.operation)}`);
  }
  return request;
}

export function sha256Digest(content: Buffer | string): string {
  return `sha256:${createHash("sha256").update(content).digest("hex")}`;
}

/** The width and height of a PNG, read from its IHDR chunk. */
export function pngSize(png: Buffer): { width: number; height: number } {
  if (png.length < 24 || png.toString("latin1", 1, 4) !== "PNG") {
    throw new Error("not a PNG image");
  }
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/**
 * Writes one media file and returns its reference, relative to the project
 * root, with PNG dimensions.
 *
 * @implements req.adapterkit.78ec2e04e8b0 Reference media as the result schema needs
 */
export function writeMedia(
  root: string,
  file: string,
  content: Buffer,
  mediaType: UiMediaRef["mediaType"],
  extra: Partial<UiMediaRef> = {},
): UiMediaRef {
  const absolute = path.resolve(root, file);
  mkdirSync(path.dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
  return {
    ref: path.relative(root, absolute).split(path.sep).join("/"),
    digest: sha256Digest(content),
    mediaType,
    bytes: content.length,
    ...(mediaType === "image/png" ? pngSize(content) : {}),
    ...extra,
  };
}

/** Writes a JSON document with a final newline, creating its folder. */
export function writeJson(root: string, file: string, value: unknown): void {
  const absolute = path.resolve(root, file);
  mkdirSync(path.dirname(absolute), { recursive: true });
  writeFileSync(absolute, `${JSON.stringify(value, null, 2)}\n`);
}
