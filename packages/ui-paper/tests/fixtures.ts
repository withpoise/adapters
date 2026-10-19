// Fakes and fixtures shared by the adapter's tests: a project with one
// mapping, Paper replaced by an in-process fake or by the fake relay, and a
// browser that renders fixed images and records its calls.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { UiAdapterRequest } from "@jensvansteen/stele-adapter-kit";
import type { ImplementationRenderer } from "@jensvansteen/stele-web-capture";
import { encode } from "jpeg-js";
import { PNG } from "pngjs";
import type { AdapterOptions } from "../src/adapter.ts";
import { parsePaperAdapterConfig } from "../src/config.ts";
import { designDigest, nodeDigest } from "../src/digest.ts";
import type { NodeContent, PageFrame, PaperDesign, Screenshot } from "../src/paper.ts";

export const FILE_ID = "01FAKEPAPERFILE00000000000";
export const LOCATOR = `https://app.paper.design/file/${FILE_ID}/p-1-0`;
export const RELAY = path.join(import.meta.dirname, "fake-paper-relay.ts");
export const SCOPE_ID = "ui.designsystem.0a1b2c3d4e5f";

export function solid(width: number, height: number, rgb: [number, number, number]): Buffer {
  const png = new PNG({ width, height });
  for (let index = 0; index < png.data.length; index += 4) {
    png.data.set([...rgb, 255], index);
  }
  return PNG.sync.write(png);
}

/** A Paper node as the fake relay and the in-process fake serve it. */
export interface FakeNode {
  /** Paper's answer at a given scale, when it differs from `image`. */
  imagesByScale?: Record<number, Screenshot>;
  width: number;
  height: number;
  worldX?: number;
  worldY?: number;
  /** The artboard's name, and the page whose root holds it. */
  name?: string;
  page?: string;
  hidden?: boolean;
  styles: Record<string, unknown>;
  jsx: string;
  image?: Screenshot;
}

export function artboard(width: number, height: number, background: string, image?: Screenshot, label = "Label"): FakeNode {
  return {
    width,
    height,
    styles: { backgroundColor: background, width: `${String(width)}px`, height: `${String(height)}px` },
    jsx: `<div style={{ width: ${String(width)}, height: ${String(height)}, backgroundColor: "${background}" }}><span style={{ fontSize: 12 }}>${label}</span></div>`,
    ...(image === undefined ? {} : { image }),
  };
}

export const png = (data: Buffer): Screenshot => ({ data, mimeType: "image/png" });

/** Paper's answer to get_screenshot: a JPEG at scale 2 of a node of `width`×`height`. */
export function shot(width: number, height: number, rgb: [number, number, number], scale = 2): Screenshot {
  const data = new Uint8Array(width * scale * height * scale * 4);
  for (let index = 0; index < data.length; index += 4) {
    data.set([...rgb, 255], index);
  }
  return { data: encode({ width: width * scale, height: height * scale, data }, 90).data, mimeType: "image/jpeg" };
}

/** The in-process Paper: nodes can change between calls, and every call is recorded. */
export class FakePaper implements PaperDesign {
  readonly calls: string[] = [];
  nodesById: Record<string, FakeNode>;

  constructor(nodes: Record<string, FakeNode>) {
    this.nodesById = nodes;
  }

  nodes(fileId: string, ids: readonly string[]): Promise<Map<string, NodeContent>> {
    this.calls.push(`nodes ${fileId} ${ids.join(",")}`);
    return Promise.resolve(
      new Map(
        ids.map((id) => {
          const node = this.nodesById[id];
          if (node === undefined) throw new Error(`Paper's get_node_info failed: Node ${id} not found`);
          return [id, { id, width: node.width, height: node.height, styles: node.styles, jsx: node.jsx }];
        }),
      ),
    );
  }

  frames(fileId: string, pageId: string): Promise<PageFrame[]> {
    this.calls.push(`frames ${fileId} ${pageId}`);
    return Promise.resolve(
      Object.entries(this.nodesById)
        .filter(([, node]) => node.page === pageId)
        .map(([id, node]) => ({ id, name: node.name ?? id, x: node.worldX ?? 0, y: node.worldY ?? 0, width: node.width, height: node.height, visible: node.hidden !== true })),
    );
  }

  screenshot(fileId: string, nodeId: string, scale?: number): Promise<Screenshot> {
    this.calls.push(`screenshot ${fileId} ${nodeId}${scale === undefined ? "" : ` @${String(scale)}`}`);
    const node = this.nodesById[nodeId];
    const image = node?.imagesByScale?.[scale ?? 2] ?? node?.image;
    return image === undefined ? Promise.reject(new Error(`no image for ${nodeId}`)) : Promise.resolve(image);
  }

  close(): Promise<void> {
    return Promise.resolve();
  }

  /** The design digest of these nodes, and of a flow's artboards per variant, as a plan records it. */
  digest(ids: readonly string[], flows?: Record<string, string[]>): string {
    return designDigest(
      FILE_ID,
      new Map(
        [...ids].sort().map((id) => {
          const node = this.nodesById[id];
          if (node === undefined) throw new Error(`no node ${id}`);
          return [id, nodeDigest({ id, ...node })];
        }),
      ),
      flows,
    );
  }
}

export function fakeRenderer(calls: unknown[]): ImplementationRenderer {
  return {
    story: (...args: unknown[]) => {
      calls.push({ story: args });
      return Promise.resolve(solid(20, 10, [250, 196, 46]));
    },
    screen: (options: unknown) => {
      calls.push({ screen: options });
      return Promise.resolve(solid(40, 30, [242, 244, 246]));
    },
    journey: (walk: unknown) => {
      calls.push({ journey: walk });
      return Promise.resolve({ video: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]), durationMs: 987 });
    },
    close: () => Promise.resolve(),
  };
}

/** A project with one mapping and the in-process fakes. */
export function fixture(mapping: object, nodes: Record<string, FakeNode>) {
  const root = mkdtempSync(path.join(tmpdir(), "ui-paper-"));
  mkdirSync(path.join(root, "mappings"));
  writeFileSync(path.join(root, "mappings/map.json"), JSON.stringify(mapping));
  const calls: unknown[] = [];
  const paper = new FakePaper(nodes);
  const options: AdapterOptions = {
    root,
    paper,
    renderer: fakeRenderer(calls),
    config: parsePaperAdapterConfig({ storybookUrl: "http://sb", appUrl: "http://app" }, {}),
  };
  return { root, options, calls, paper };
}

/** Writes a design the fake relay serves, and returns the environment that points the adapter at it. */
export function relayEnvironment(root: string, nodes: Record<string, FakeNode>, extra: { notRunning?: boolean; limitReached?: boolean; open?: boolean; listing?: "current" | "legacy" | "none"; listedAs?: "file" | "folder" | "none" } = {}): NodeJS.ProcessEnv {
  const design = {
    files: [{ id: FILE_ID, name: "Design system", open: extra.open ?? true, ...(extra.listedAs === undefined ? {} : { listedAs: extra.listedAs }) }],
    ...(extra.listing === undefined ? {} : { listing: extra.listing }),
    ...(extra.notRunning === true ? { notRunning: true } : {}),
    ...(extra.limitReached === true ? { limitReached: true } : {}),
    nodes: Object.fromEntries(
      Object.entries(nodes).map(([id, node]) => [
        id,
        { ...node, image: node.image === undefined ? undefined : { mimeType: node.image.mimeType, base64: node.image.data.toString("base64") } },
      ]),
    ),
  };
  writeFileSync(path.join(root, "fake-design.json"), JSON.stringify(design));
  return {
    ...process.env,
    STELE_UI_PAPER_RELAY: RELAY,
    FAKE_PAPER_DESIGN: path.join(root, "fake-design.json"),
    FAKE_PAPER_LOG: path.join(root, "relay.log"),
  };
}

export function scope(kind: "component-set" | "surface-set" | "flow", variants: UiAdapterRequest["scopes"][number]["variants"], digest: string) {
  return {
    id: SCOPE_ID,
    kind,
    links: {},
    behavior: [],
    design: { provider: "paper", locator: LOCATOR, digest },
    entrypoint: { kind: kind === "component-set" ? "storybook" : kind === "flow" ? "web-flow" : "web-app", ref: "mappings/map.json" },
    variants,
    inputDigest: `sha256:${"1".repeat(64)}`,
    inventory: "artifacts/ui/inventories/scope.json",
  } satisfies UiAdapterRequest["scopes"][number];
}

export function captureOf(member: string, variant: string, digest: string, environment = {}) {
  return {
    id: `${SCOPE_ID}.${member}.${variant}.render`,
    scope: SCOPE_ID,
    member,
    variant,
    kind: "render" as const,
    environment,
    designDigest: digest,
    inventoryDigest: `sha256:${"2".repeat(64)}`,
    inputDigest: `sha256:${"1".repeat(64)}`,
  };
}

export const componentMapping = {
  kind: "components",
  members: [
    { key: "button-primary", title: "Button — primary", paper: { node: "1-0" }, story: { id: "atoms-button--playground", args: { variant: "primary" } } },
    { key: "switch-on", title: "Switch — on", paper: { node: "2-0" }, story: { id: "atoms-switch--checked" } },
  ],
};

export const componentNodes = (): Record<string, FakeNode> => ({
  "1-0": artboard(20, 10, "#fac42e", shot(20, 10, [250, 196, 46])),
  "2-0": artboard(46, 36, "#208ca0", shot(46, 36, [32, 140, 160])),
});

export const screenMapping = {
  kind: "screens",
  members: [
    { key: "orders", title: "Orders", route: "/orders", user: "shopper@example.com", paper: { desktop: "3-0" } },
    { key: "login", title: "Login", route: "/login", paper: { desktop: "4-0", mobile: "5-0" } },
  ],
};

export const screenNodes = (): Record<string, FakeNode> => ({
  "3-0": artboard(40, 30, "#f2f4f6", shot(40, 30, [242, 244, 246])),
  "4-0": artboard(40, 30, "#f2f4f6", shot(40, 30, [242, 244, 246])),
  "5-0": artboard(40, 30, "#000000", shot(40, 30, [0, 0, 0])),
});

export const desktop = { key: "desktop", environment: { viewport: { width: 1440, height: 1000 } } };
export const mobile = { key: "mobile", environment: { viewport: { width: 375, height: 812 } } };

/** An artboard placed on a page. */
export function placed(name: string, page: string, worldX: number, worldY: number, extra: Partial<FakeNode> = {}): FakeNode {
  return { ...artboard(40, 30, "#f2f4f6", shot(40, 30, [242, 244, 246]), name), name, page, worldX, worldY, ...extra };
}

export const flowMapping = {
  kind: "flow",
  user: "shopper@example.com",
  sources: { desktop: { page: "p-1" }, mobile: { page: "p-2" } },
  record: ["desktop"],
  checkpoints: [
    { key: "cart", frame: "Cart", route: "/cart" },
    { key: "payment", frame: "Payment", route: "/pay", click: "Continue" },
  ],
};

/** Two pages: desktop Cart and Payment side by side (out of Paper's order), mobile Cart only, and a hidden draft. */
export const flowNodes = (): Record<string, FakeNode> => ({
  "20-0": placed("Payment", "p-1", 500, 4),
  "10-0": placed("Cart", "p-1", 0, 0),
  "30-0": placed("Draft", "p-1", 900, 0, { hidden: true }),
  "40-0": placed("Cart", "p-2", 0, 0),
});

/** The digest a plan records for `flowNodes` with `flowMapping`. */
export function flowDigest(paper: FakePaper): string {
  return paper.digest(["10-0", "20-0", "40-0"], { desktop: ["10-0", "20-0"], mobile: ["40-0"] });
}
