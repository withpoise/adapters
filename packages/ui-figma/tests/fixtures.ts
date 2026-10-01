// Fakes and fixtures shared by the adapter's tests: a project with one
// mapping, Figma and the browser replaced by fakes that record their calls.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { UiAdapterRequest } from "@jensvansteen/stele-adapter-kit";
import { PNG } from "pngjs";
import { type AdapterOptions, figmaDesignDigest } from "../src/adapter.ts";
import { parseFigmaAdapterConfig } from "../src/config.ts";
import type { FigmaLocator, FigmaNode } from "../src/figma.ts";

export function solid(width: number, height: number, rgb: [number, number, number]): Buffer {
  const png = new PNG({ width, height });
  for (let index = 0; index < png.data.length; index += 4) {
    png.data[index] = rgb[0];
    png.data[index + 1] = rgb[1];
    png.data[index + 2] = rgb[2];
    png.data[index + 3] = 255;
  }
  return PNG.sync.write(png);
}

export const LOCATOR = "https://www.figma.com/design/k5vPlsiL0SB46JiL4mNBPz/Design-system?version-id=42";

/** A project with one mapping, and fakes that render fixed images and record their calls. */
export function fixture(mapping: object, designs: Record<string, Buffer>) {
  const root = mkdtempSync(path.join(tmpdir(), "ui-figma-"));
  mkdirSync(path.join(root, "mappings"));
  writeFileSync(path.join(root, "mappings/map.json"), JSON.stringify(mapping));
  const renders = new Map<string, string>();
  for (const [id, png] of Object.entries(designs)) {
    const file = path.join(root, `${id.replace(":", "-")}.png`);
    writeFileSync(file, png);
    renders.set(id, file);
  }
  const calls: unknown[] = [];
  const options: AdapterOptions = {
    root,
    figma: {
      nodes: (_locator: FigmaLocator, ids: readonly string[]) =>
        Promise.resolve(new Map(ids.map((id) => [id, { id, name: `node ${id}`, type: "COMPONENT" } as FigmaNode]))),
      renders: (locator: FigmaLocator, ids: readonly string[]) => {
        calls.push({ figma: locator, ids });
        return Promise.resolve(new Map(ids.filter((id) => renders.has(id)).map((id) => [id, renders.get(id) ?? ""])));
      },
    },
    renderer: {
      story: (...args: unknown[]) => {
        calls.push({ story: args });
        return Promise.resolve(solid(20, 10, [254, 206, 31]));
      },
      screen: (options: unknown) => {
        calls.push({ screen: options });
        return Promise.resolve(solid(40, 30, [245, 246, 247]));
      },
      close: () => Promise.resolve(),
    },
    config: parseFigmaAdapterConfig({ storybookUrl: "http://sb", appUrl: "http://app" }, {}),
  };
  return { root, options, calls };
}

export function scope(kind: "component-set" | "surface-set", variants: UiAdapterRequest["scopes"][number]["variants"]) {
  return {
    id: "ui.designsystem.0a1b2c3d4e5f",
    kind,
    links: {},
    behavior: [],
    design: { provider: "figma", locator: LOCATOR, digest: figmaDesignDigest(LOCATOR) },
    entrypoint: { kind: kind === "component-set" ? "storybook" : "web-app", ref: "mappings/map.json" },
    variants,
    inputDigest: `sha256:${"1".repeat(64)}`,
    inventory: "artifacts/ui/inventories/scope.json",
  } satisfies UiAdapterRequest["scopes"][number];
}

export function captureOf(member: string, variant: string, environment = {}) {
  return {
    id: `ui.designsystem.0a1b2c3d4e5f.${member}.${variant}.render`,
    scope: "ui.designsystem.0a1b2c3d4e5f",
    member,
    variant,
    kind: "render" as const,
    environment,
    designDigest: figmaDesignDigest(LOCATOR),
    inventoryDigest: `sha256:${"2".repeat(64)}`,
    inputDigest: `sha256:${"1".repeat(64)}`,
  };
}

export const componentMapping = {
  kind: "components",
  members: [
    {
      key: "button-primary-md",
      title: "Button — primary, md",
      figma: { node: "1:1", set: "1:0", setName: "Button (Main)", variant: "Type=Primary" },
      story: { id: "atoms-button--playground", args: { variant: "primary" } },
    },
    {
      key: "switch-on",
      title: "Switch — on",
      figma: { node: "1:2", set: "1:3", setName: "Switch", variant: "Active=True" },
      story: { id: "atoms-switch--checked" },
    },
  ],
};

export const screenMapping = {
  kind: "screens",
  members: [
    { key: "rents", title: "Rents", route: "/rents", user: "resident@example.com", figma: { desktop: "2:1" } },
    { key: "login", title: "Login", route: "/login", figma: { desktop: "2:2", mobile: "2:3" } },
  ],
};

/** A Figma node with a box, for flow and prototype documents. */
export function frameNode(id: string, name: string, x: number, y: number, extra: Partial<FigmaNode> = {}): FigmaNode {
  return { id, name, type: "FRAME", absoluteBoundingBox: { x, y, width: 100, height: 200 }, children: [{ id: `${id}-t`, name: "Title", type: "TEXT", characters: name }], ...extra };
}

/** A container (section or page) holding `children`. */
export function containerNode(id: string, type: "SECTION" | "CANVAS", children: FigmaNode[], extra: Partial<FigmaNode> = {}): FigmaNode {
  return { id, name: `${type} ${id}`, type, children, ...extra };
}

/** A prototype link from a node to a frame. */
export function linkTo(destinationId: string, navigation = "NAVIGATE") {
  return { trigger: { type: "ON_CLICK" }, actions: [{ type: "NODE", destinationId, navigation }] };
}

/**
 * A project with one mapping and a fake Figma that serves node documents
 * (depth 1 without grandchildren) and fixed renders, recording every call;
 * the renderer records screens, stories, and journeys.
 */
export function designFixture(mapping: object, documents: FigmaNode[], designs: Record<string, Buffer> = {}, config: object = {}) {
  const { root, options, calls } = fixture(mapping, designs);
  const byId = new Map<string, FigmaNode>();
  const index = (node: FigmaNode) => {
    byId.set(node.id, node);
    for (const child of node.children ?? []) index(child);
  };
  documents.forEach(index);
  const figmaCalls: { ids: readonly string[]; depth?: number; scale?: number; kind: string }[] = [];
  const renders = new Map<string, string>();
  for (const [id, png] of Object.entries(designs)) {
    const file = path.join(root, `${id.replace(":", "-")}.render.png`);
    writeFileSync(file, png);
    renders.set(id, file);
  }
  options.figma = {
    nodes: (_locator: FigmaLocator, ids: readonly string[], depth?: number) => {
      figmaCalls.push({ kind: "nodes", ids, ...(depth === undefined ? {} : { depth }) });
      return Promise.resolve(
        new Map(
          ids.map((id) => {
            const node = byId.get(id);
            if (node === undefined) throw new Error(`Figma node ${id} does not exist in file`);
            return [id, depth === 1 ? { ...node, children: (node.children ?? []).map((child) => ({ ...child, children: [] })) } : node];
          }),
        ),
      );
    },
    renders: (_locator: FigmaLocator, ids: readonly string[], scale?: number) => {
      figmaCalls.push({ kind: "renders", ids, ...(scale === undefined ? {} : { scale }) });
      return Promise.resolve(new Map(ids.filter((id) => renders.has(id)).map((id) => [id, renders.get(id) ?? ""])));
    },
  };
  options.renderer = {
    ...options.renderer,
    journey: (walk: { appUrl: string; viewport: object; user?: string; steps: readonly { key: string; route: string }[] }) => {
      calls.push({ journey: walk });
      return Promise.resolve({ video: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]), durationMs: 1234 });
    },
  };
  options.config = parseFigmaAdapterConfig({ storybookUrl: "http://sb", appUrl: "http://app", ...config }, {});
  return { root, options, calls, figmaCalls };
}

export function flowScope(variants: UiAdapterRequest["scopes"][number]["variants"]) {
  return { ...scope("surface-set", variants), kind: "flow" as const, entrypoint: { kind: "web-flow", ref: "mappings/map.json" } };
}

export const desktop = { key: "desktop", environment: { viewport: { width: 1440, height: 1000 } } };
export const mobile = { key: "mobile", environment: { viewport: { width: 375, height: 812 } } };

/** A Storybook index.json (version 5) with a docs entry and one story per ID. */
export function storybookIndex(ids: string[]) {
  return {
    v: 5,
    entries: Object.fromEntries([
      ["atoms-button--docs", { type: "docs", id: "atoms-button--docs", name: "Docs", title: "Atoms/Button", importPath: "./button.mdx" }],
      ...ids.map((id) => [id, { type: "story", id, name: "Default", title: `Atoms/${id.split("--")[0]?.split("-")[1] ?? id}`, importPath: "./x.stories.tsx" }]),
    ]),
  };
}

/** A fake Figma REST API serving node documents (with `depth`) for the fixture token, recording each request. */
export async function fakeFigmaApi(documents: FigmaNode[]): Promise<{ url: string; requests: string[]; close: () => void }> {
  const { createServer } = await import("node:http");
  const byId = new Map<string, FigmaNode>();
  const index = (node: FigmaNode) => {
    byId.set(node.id, node);
    for (const child of node.children ?? []) index(child);
  };
  documents.forEach(index);
  const requests: string[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    requests.push(url.pathname + url.search);
    if (request.headers["x-figma-token"] !== "fixture-token" || !url.pathname.endsWith("/nodes")) {
      response.writeHead(404).end();
      return;
    }
    const depth = url.searchParams.get("depth");
    const nodes = Object.fromEntries(
      (url.searchParams.get("ids") ?? "").split(",").map((id) => {
        const node = byId.get(id) ?? { id, name: `Variant ${id}`, type: "COMPONENT", absoluteBoundingBox: { x: 5, y: 5, width: 20, height: 10 } };
        return [id, { document: depth === "1" ? { ...node, children: (node.children ?? []).map((child) => ({ ...child, children: [] })) } : node }];
      }),
    );
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ nodes }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return { url: `http://127.0.0.1:${String(port)}/v1`, requests, close: () => server.close() };
}

/** A project whose one UI scope is a Figma design the adapter command discovers. */
export function steleProject(root: string, cli: string, options: { kind: "flow" | "component-set" | "surface-set"; mapping: object; variants: object[]; files?: Record<string, string> }): string {
  const scopeId = "ui.design.0a1b2c3d4e5f";
  const files: Record<string, string> = {
    "stele.config.json": JSON.stringify({
      schemaVersion: 1,
      adapter: "openspec",
      change: "design",
      ui: { providers: { figma: { allowedPrefixes: ["https://www.figma.com/design/k5vPlsiL0SB46JiL4mNBPz/"] } }, adapter: { command: ["node", cli] } },
    }),
    "openspec/changes/design/specs/design/spec.md":
      "## ADDED Requirements\n\n### Requirement: Show the design\nVerification-ID: req.design.000000000000\n\nThe app SHALL look as designed.\n\n" +
      "#### Scenario: Show it\nVerification-ID: scn.design.000000000001\n\n- **WHEN** it is shown\n- **THEN** it looks as designed\n",
    "openspec/changes/design/ui-verification-plan.json": JSON.stringify({
      schemaVersion: 1,
      changeId: "design",
      scopes: [
        {
          id: scopeId,
          kind: options.kind,
          links: { scenarios: ["scn.design.000000000001"] },
          design: { provider: "figma", locator: LOCATOR, digest: figmaDesignDigest(LOCATOR) },
          entrypoint: { kind: options.kind === "component-set" ? "storybook" : options.kind === "flow" ? "web-flow" : "web-app", ref: "mappings/map.json" },
          variants: options.variants,
        },
      ],
    }),
    "mappings/map.json": JSON.stringify(options.mapping),
    ...options.files,
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return scopeId;
}
