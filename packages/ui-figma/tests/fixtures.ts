// Fakes and fixtures shared by the adapter's tests: a project with one
// mapping, Figma and the browser replaced by fakes that record their calls.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { UiAdapterRequest } from "@stele/adapter-kit";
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
