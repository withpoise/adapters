// A component set whose members are the stories Storybook indexes: its
// index.json (served or built) says which stories there are, and each
// story's `parameters.design`, in the designs addon's format, says which
// design it implements. A hand mapping still overrides any story.
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { type ImplementationRenderer, reachable, ServiceUnavailableError } from "./capture.ts";
import type { WebCaptureConfig } from "./config.ts";
import type { DesignMember } from "./members.ts";

/** A story as Storybook's index lists it. */
export interface StoryEntry {
  id: string;
  title: string;
  name: string;
}

/** A hand-written override of one derived story member; the provider adds its own node field. */
export interface StoryOverride {
  skip?: boolean;
  title?: string;
  args?: Record<string, string | number | boolean>;
  viewportWidth?: number;
  tolerance?: number;
  notApplicable?: Record<string, string>;
}

export interface StorybookMapping<Override extends StoryOverride = StoryOverride> {
  kind: "storybook";
  /** Where the index is: the configured Storybook URL, or a built Storybook directory. */
  index: { url: true } | { dir: string };
  /** Glob patterns over story titles (`*` within a segment, `**` across them). */
  include?: string[];
  exclude?: string[];
  /** Where `parameters.design` comes from: the Storybook preview (default), a file `storybook extract` wrote, or nowhere. */
  parameters?: "preview" | "none" | { file: string };
  members?: Record<string, Override>;
}

/** One entry of a story's `parameters.design`. */
export interface DesignLink {
  type?: string;
  url?: string;
  name?: string;
  node?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Problems of a storybook mapping's structure; empty when it is sound. */
export function storybookMappingProblems(mapping: StorybookMapping): string[] {
  const problems: string[] = [];
  const index = mapping.index as unknown;
  if (!isRecord(index) || !((index["url"] === true && index["dir"] === undefined) || (typeof index["dir"] === "string" && index["dir"] !== "" && index["url"] === undefined))) {
    problems.push('index must be {"url": true} or {"dir": "<built Storybook directory>"}');
  }
  for (const field of ["include", "exclude"] as const) {
    const patterns = mapping[field] as unknown;
    if (patterns !== undefined && (!Array.isArray(patterns) || !patterns.every((pattern) => typeof pattern === "string" && pattern !== ""))) {
      problems.push(`${field} must list title patterns`);
    }
  }
  const parameters = mapping.parameters as unknown;
  if (parameters !== undefined && parameters !== "preview" && parameters !== "none" && !(isRecord(parameters) && typeof parameters["file"] === "string")) {
    problems.push('parameters must be "preview", "none", or {"file": "<extracted stories JSON>"}');
  }
  if (mapping.members !== undefined && !isRecord(mapping.members)) {
    problems.push("members must map story IDs to overrides");
  }
  return problems;
}

/** Whether a story title matches a pattern: `**` matches anything, `*` anything but `/`. */
export function titleMatches(pattern: string, title: string): boolean {
  const expression = pattern
    .split("**")
    .map((part) =>
      part
        .split("*")
        .map((literal) => literal.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
        .join("[^/]*"),
    )
    .join(".*");
  return new RegExp(`^${expression}$`).test(title);
}

/** The indexed stories the patterns select, ordered by story ID; docs entries are never stories. */
export function selectStories(entries: readonly StoryEntry[], include?: readonly string[], exclude?: readonly string[]): StoryEntry[] {
  return entries
    .filter((entry) => include === undefined || include.some((pattern) => titleMatches(pattern, entry.title)))
    .filter((entry) => !(exclude ?? []).some((pattern) => titleMatches(pattern, entry.title)))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * The stories of a Storybook `index.json` in version 4 or 5; another version,
 * or a document that is not an index, is refused naming where it was read.
 *
 * @implements req.storybookinventory.ae1e572f4aec
 */
export function parseStorybookIndex(text: string, where: string): StoryEntry[] {
  let index: unknown;
  try {
    index = JSON.parse(text) as unknown;
  } catch {
    throw new Error(`Storybook's index at ${where} is not JSON`);
  }
  if (!isRecord(index) || !isRecord(index["entries"])) {
    throw new Error(`Storybook's index at ${where} has no entries; it is not an index.json`);
  }
  if (index["v"] !== 4 && index["v"] !== 5) {
    throw new Error(`Storybook's index at ${where} is version ${String(index["v"])}; only versions 4 and 5 are read`);
  }
  return Object.values(index["entries"])
    .filter((entry): entry is Record<string, unknown> => isRecord(entry) && entry["type"] === "story")
    .map((entry) => ({ id: String(entry["id"]), title: String(entry["title"]), name: String(entry["name"]) }));
}

/** Reads the index from the configured Storybook, or from a built Storybook directory. */
export async function readStorybookIndex(root: string, index: StorybookMapping["index"], config: Pick<WebCaptureConfig, "storybookUrl">, fetchImpl: typeof fetch = fetch): Promise<StoryEntry[]> {
  if ("dir" in index) {
    const file = path.resolve(root, index.dir, "index.json");
    if (!existsSync(file)) {
      throw new ServiceUnavailableError(`storybook is unavailable: ${index.dir} has no index.json; build Storybook first`);
    }
    return parseStorybookIndex(readFileSync(file, "utf8"), path.join(index.dir, "index.json"));
  }
  const url = config.storybookUrl;
  if (url === undefined) {
    throw new ServiceUnavailableError("storybook is unavailable: no Storybook URL; set storybookUrl or STELE_UI_STORYBOOK_URL");
  }
  const where = `${url}/index.json`;
  let response: Response;
  try {
    response = await fetchImpl(where, { signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new ServiceUnavailableError(`storybook is unavailable at ${url}`);
  }
  if (response.status >= 500) {
    throw new ServiceUnavailableError(`storybook is unavailable at ${url}: it answered ${String(response.status)}`);
  }
  if (!response.ok) {
    throw new Error(`Storybook answered ${String(response.status)} for ${where}`);
  }
  return parseStorybookIndex(await response.text(), where);
}

/** Each story's `parameters.design` from a file in the shape `storybook extract` writes: `{stories: {<id>: {parameters}}}`. */
export function readParametersFile(root: string, file: string): Map<string, unknown> {
  const absolute = path.resolve(root, file);
  if (!existsSync(absolute)) {
    throw new Error(`the parameters file ${file} does not exist`);
  }
  const document = JSON.parse(readFileSync(absolute, "utf8")) as unknown;
  if (!isRecord(document) || !isRecord(document["stories"])) {
    throw new Error(`the parameters file ${file} has no stories`);
  }
  const designs = new Map<string, unknown>();
  for (const [id, story] of Object.entries(document["stories"])) {
    const parameters = isRecord(story) ? story["parameters"] : undefined;
    if (isRecord(parameters) && parameters["design"] !== undefined) {
      designs.set(id, parameters["design"]);
    }
  }
  return designs;
}

/** Serves a built Storybook directory on a local port, for reading its preview. */
async function serveDirectory(directory: string): Promise<{ url: string; server: Server }> {
  const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml" };
  const server = createServer((request, response) => {
    const relative = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname).replace(/^\/+/, "") || "index.html";
    const file = path.resolve(directory, relative);
    if (!file.startsWith(path.resolve(directory) + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, server };
}

/**
 * Each story's `parameters.design`, from where the mapping says: the Storybook
 * preview (served, or a built directory served locally), a parameters file,
 * or nowhere. A preview that cannot be read because Storybook or Playwright
 * is missing is unavailable.
 *
 * @implements req.storybookinventory.decdde738e0e
 */
export async function readStoryDesigns(root: string, mapping: StorybookMapping, config: Pick<WebCaptureConfig, "storybookUrl">, renderer: ImplementationRenderer): Promise<Map<string, unknown>> {
  const source = mapping.parameters ?? "preview";
  if (source === "none") {
    return new Map();
  }
  if (typeof source === "object") {
    return readParametersFile(root, source.file);
  }
  if (renderer.storyParameters === undefined) {
    throw new Error("this renderer cannot read story parameters from a Storybook preview");
  }
  let served: { url: string; server: Server } | undefined;
  try {
    let url: string;
    if ("dir" in mapping.index) {
      served = await serveDirectory(path.resolve(root, mapping.index.dir));
      url = served.url;
    } else {
      if (config.storybookUrl === undefined || !(await reachable(config.storybookUrl))) {
        throw new ServiceUnavailableError(`storybook is unavailable at ${config.storybookUrl ?? "(no URL)"}`);
      }
      url = config.storybookUrl;
    }
    return await renderer.storyParameters(url);
  } catch (error) {
    if ((error as { code?: string }).code === "ERR_MODULE_NOT_FOUND") {
      throw new ServiceUnavailableError("playwright is not installed; it reads story parameters from the Storybook preview");
    }
    throw error;
  } finally {
    served?.server.close();
  }
}

/**
 * The design entries of a story's `parameters.design` per variant: a single
 * entry is the story's design in every variant (`*`); in a list, an entry
 * named after a planned variant is that variant's.
 */
export function designLinks(design: unknown, planned: readonly string[]): Record<string, DesignLink> {
  const entries = (Array.isArray(design) ? design : design === undefined ? [] : [design]).filter(isRecord) as DesignLink[];
  const [only] = entries;
  if (entries.length === 1 && only !== undefined && (only.name === undefined || !planned.includes(only.name))) {
    return { "*": only };
  }
  return Object.fromEntries(entries.filter((entry) => entry.name !== undefined && planned.includes(entry.name)).map((entry) => [entry.name ?? "", entry]));
}

/**
 * One `story` member per selected story, with its design nodes from its
 * links, and each hand-written override applied field by field; `skip`
 * drops a story, and an override for a story the index does not select is
 * refused.
 *
 * @implements req.storybookinventory.023a60111bdf
 */
export function storyMembers<Override extends StoryOverride>(
  stories: readonly StoryEntry[],
  linkedNodes: (story: StoryEntry) => Record<string, string>,
  overrides: Readonly<Record<string, Override>> = {},
  overrideNodes: (override: Override) => Record<string, string> | undefined = () => undefined,
): DesignMember[] {
  const selected = new Set(stories.map((story) => story.id));
  const unknown = Object.keys(overrides).filter((id) => !selected.has(id));
  if (unknown.length > 0) {
    throw new Error(`the mapping's members name ${unknown.join(", ")}, which the index does not select`);
  }
  return stories.flatMap((story): DesignMember[] => {
    const override = overrides[story.id];
    if (override?.skip === true) {
      return [];
    }
    const nodes = (override === undefined ? undefined : overrideNodes(override)) ?? linkedNodes(story);
    return [
      {
        key: story.id,
        kind: "story",
        title: override?.title ?? `${story.title} / ${story.name}`,
        nodes,
        notApplicable: override?.notApplicable ?? {},
        implementation: {
          kind: "component",
          implementation: {
            story: { id: story.id, ...(override?.args === undefined ? {} : { args: override.args }) },
            ...(override?.viewportWidth === undefined ? {} : { viewportWidth: override.viewportWidth }),
            ...(override?.tolerance === undefined ? {} : { tolerance: override.tolerance }),
          },
        },
      },
    ];
  });
}
