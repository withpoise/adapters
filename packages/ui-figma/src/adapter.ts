// The Stele UI adapter with Figma as the design provider: Storybook renders
// components and stories, and the running app renders screens and flow
// checkpoints and records flow journeys. Stele writes a UiAdapterRequestV1
// and runs `stele-ui-figma --request <path>`; the adapter writes an
// inventory per scope (discover) or a result manifest (capture). Stele never
// compares pixels: this adapter decides `matched` or `mismatched` with the
// kit's judgement.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  designToJudge,
  readUiRequest,
  thumbnailFromPng,
  UNAVAILABLE,
  type UiAdapterInventory,
  type UiAdapterRequest,
  type UiRequestCapture,
  type UiRequestScope,
  type UiResultEntry,
  writeJson,
  writeThumbnail,
} from "@jensvansteen/stele-adapter-kit";
import {
  buildFlow,
  type DesignFrame,
  type DesignMember,
  designLinks,
  flowPlanProblems,
  type ImplementationRenderer,
  inventoryMember,
  judgeCapture,
  type MemberSource,
  memberNodes,
  memberVariants,
  readStorybookIndex,
  readStoryDesigns,
  recordJourney,
  Renderer,
  renderImplementation,
  ServiceUnavailableError,
  selectStories,
  storyMembers,
  unmappedCheckpointReason,
  unreachableService,
} from "@jensvansteen/stele-web-capture";
import { configFileName, type FigmaAdapterConfig, loadFigmaAdapterConfig } from "./config.ts";
import {
  designSourceDigest,
  FigmaClient,
  type FigmaLocator,
  type FigmaNode,
  FigmaUnavailableError,
  normalizeNodeId,
  parseFigmaLocator,
  readFigmaToken,
} from "./figma.ts";
import { sourceFrames } from "./flow.ts";
import { checkMappingFits, type Mapping, memberFigmaNodes, readMapping } from "./mapping.ts";

export type { ImplementationRenderer } from "@jensvansteen/stele-web-capture";
/** Storybook or the app is unavailable; shared with @jensvansteen/stele-web-capture. */
export { ServiceUnavailableError as ProviderUnavailableError } from "@jensvansteen/stele-web-capture";

export const PROVIDER = "figma";
export const PROVIDER_VERSION = "1.1.0";

/** The Figma side a discovery and a capture need. */
export type DesignSource = Pick<FigmaClient, "nodes" | "renders">;

export interface AdapterOptions {
  root: string;
  figma: DesignSource;
  renderer: ImplementationRenderer;
  config: FigmaAdapterConfig;
  log?: (line: string) => void;
}

/** The design digest a Figma scope plans: the SHA-256 of its locator, which pins the version. */
export function figmaDesignDigest(locator: string): string {
  return `sha256:${createHash("sha256").update(locator).digest("hex")}`;
}

/**
 * The pinned Figma file of a scope; a locator without a version, or a digest
 * that is not its own, is refused.
 *
 * @implements req.uifigma.82750f25e76d
 */
export function scopeLocator(scope: UiRequestScope): FigmaLocator {
  if (scope.design.provider !== PROVIDER) {
    throw new Error(`scope ${scope.id} uses provider ${scope.design.provider}, not ${PROVIDER}`);
  }
  if (scope.design.digest !== figmaDesignDigest(scope.design.locator)) {
    throw new Error(`scope ${scope.id}: design.digest is not the SHA-256 of its locator`);
  }
  const locator = parseFigmaLocator(scope.design.locator);
  if (locator.version === undefined) {
    throw new Error(`scope ${scope.id}: the design locator must pin a version-id`);
  }
  return locator;
}

/** A deep link to one node of the scope's pinned file: its locator with the node's `node-id`. */
export function nodeLocator(locator: string, node: string): string {
  const url = new URL(locator);
  url.searchParams.set("node-id", normalizeNodeId(node).replace(":", "-"));
  return url.toString();
}

function normalizeNodes(nodes: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.entries(nodes).map(([variant, node]) => [variant, normalizeNodeId(node)]));
}

/**
 * The Figma nodes a story's `parameters.design` links, per variant: entries
 * whose URL is a Figma URL of the scope's file with a `node-id`. A link to
 * another Figma file is refused.
 *
 * @implements req.storybookinventory.decdde738e0e
 */
export function figmaStoryNodes(story: string, design: unknown, planned: readonly string[], locator: FigmaLocator, log?: (line: string) => void): Record<string, string> {
  const nodes: Record<string, string> = {};
  for (const [variant, link] of Object.entries(designLinks(design, planned))) {
    let url: URL;
    try {
      url = new URL(link.url ?? "");
    } catch {
      continue;
    }
    const file = /^\/(?:design|file|proto)\/([0-9A-Za-z]{22,128})(?:\/|$)/.exec(url.pathname)?.[1];
    if (!/(^|\.)figma\.com$/.test(url.hostname) || file === undefined) {
      continue;
    }
    if (file !== locator.fileKey) {
      throw new Error(`story ${story} links Figma file ${file}, not the scope's file ${locator.fileKey}`);
    }
    const node = url.searchParams.get("node-id");
    if (node === null) {
      log?.(`story ${story}: its ${variant === "*" ? "" : `${variant} `}design link names no node-id; it is left without a design`);
      continue;
    }
    nodes[variant] = normalizeNodeId(node);
  }
  return nodes;
}

/** What a scope's mapping and its pinned design make of the scope's members. */
export interface ResolvedScope {
  locator: FigmaLocator;
  mapping: Mapping;
  planned: string[];
  source: MemberSource;
  /** Every member node's full document. */
  nodes: Map<string, FigmaNode>;
}

async function memberSource(mapping: Mapping, planned: string[], locator: FigmaLocator, options: AdapterOptions): Promise<MemberSource> {
  switch (mapping.kind) {
    case "components":
    case "screens":
      return {
        members: mapping.members.map(
          (member): DesignMember => ({
            key: member.key,
            kind: mapping.kind === "components" ? "component" : "screen",
            title: member.title,
            nodes: normalizeNodes(memberFigmaNodes(mapping, member)),
            notApplicable: member.notApplicable ?? {},
            implementation: mapping.kind === "components" ? { kind: "component", implementation: member as never } : { kind: "screen", implementation: member as never },
          }),
        ),
      };
    case "flow": {
      const problems = flowPlanProblems(mapping, planned);
      if (problems.length > 0) {
        throw new Error(`the flow mapping does not fit its scope:\n${problems.join("\n")}`);
      }
      const frames = new Map<string, DesignFrame[]>();
      for (const variant of planned) {
        const source = mapping.sources[variant];
        if (source !== undefined) {
          frames.set(variant, await sourceFrames(options.figma, locator, source));
        }
      }
      return buildFlow(mapping, planned, frames);
    }
    case "storybook": {
      const stories = selectStories(await readStorybookIndex(options.root, mapping.index, options.config), mapping.include, mapping.exclude);
      const designs = await readStoryDesigns(options.root, mapping, options.config, options.renderer);
      return {
        members: storyMembers(
          stories,
          (story) => figmaStoryNodes(story.id, designs.get(story.id), planned, locator, options.log),
          mapping.members,
          (override) => (override.figma === undefined ? undefined : normalizeNodes({ "*": override.figma.node, ...(override.figma.variants ?? {}) })),
        ),
      };
    }
  }
}

/**
 * Resolves a scope: its pinned file, its mapping (which must fit the scope's
 * kind), the members the mapping and the design make, and their nodes.
 */
export async function resolveScope(scope: UiRequestScope, options: AdapterOptions): Promise<ResolvedScope> {
  const locator = scopeLocator(scope);
  const mapping = readMapping(options.root, scope.entrypoint.ref);
  checkMappingFits(mapping, scope);
  const planned = scope.variants.map((variant) => variant.key);
  const source = await memberSource(mapping, planned, locator, options);
  const ids = memberNodes(source.members);
  const nodes = ids.length === 0 ? new Map<string, FigmaNode>() : await options.figma.nodes(locator, ids);
  for (const id of ids) {
    if (!nodes.has(id)) {
      throw new Error(`Figma node ${id} is missing`);
    }
  }
  return { locator, mapping, planned, source, nodes };
}

function nodeDocuments(resolved: ResolvedScope, member: DesignMember): FigmaNode[] {
  return Object.values(member.nodes).map((id) => {
    const node = resolved.nodes.get(id);
    if (node === undefined) {
      throw new Error(`member ${member.key}: Figma node ${id} is missing`);
    }
    return node;
  });
}

/**
 * Thumbnails of every node a member declares as a design, from Figma's image
 * API at the scale that fits the configured width; a failed render is logged
 * and leaves its design without a thumbnail.
 *
 * @implements req.designcoveragedata.56346c25cd7d
 */
export async function figmaThumbnails(resolved: ResolvedScope, width: number, options: AdapterOptions): Promise<Map<string, Buffer>> {
  const byScale = new Map<number, string[]>();
  for (const id of memberNodes(resolved.source.members)) {
    const nodeWidth = resolved.nodes.get(id)?.absoluteBoundingBox?.width;
    const scale = nodeWidth === undefined || nodeWidth <= 0 ? 1 : Math.min(1, Math.max(0.01, Math.floor((width / nodeWidth) * 100) / 100));
    byScale.set(scale, [...(byScale.get(scale) ?? []), id]);
  }
  const thumbnails = new Map<string, Buffer>();
  for (const [scale, ids] of byScale) {
    try {
      const renders = await options.figma.renders(resolved.locator, ids, scale);
      for (const id of ids) {
        const file = renders.get(id);
        if (file === undefined) {
          options.log?.(`Figma rendered no thumbnail of ${id}`);
          continue;
        }
        thumbnails.set(id, thumbnailFromPng(readFileSync(file), width));
      }
    } catch (error) {
      if (error instanceof FigmaUnavailableError) {
        throw error;
      }
      options.log?.(`thumbnails at scale ${String(scale)} failed: ${(error as Error).message}`);
    }
  }
  return thumbnails;
}

/**
 * Writes each scope's inventory: one member per mapping entry, story, or flow
 * checkpoint, digested from its Figma nodes, with every planned variant
 * listed and its design declared.
 *
 * @implements req.uifigma.030ff307ca3d
 * @implements req.designcoveragedata.3785b7237b9a
 * @implements req.designcoveragedata.b62cbe019f2a
 * @implements req.designflows.88d38762b983
 * @implements req.storybookinventory.d560525f2596
 */
export async function discover(request: UiAdapterRequest, options: AdapterOptions): Promise<void> {
  for (const scope of request.scopes) {
    const resolved = await resolveScope(scope, options);
    const thumbnails = options.config.thumbnails === undefined ? new Map<string, Buffer>() : await figmaThumbnails(resolved, options.config.thumbnails.width, options);
    const inventory: UiAdapterInventory = {
      schemaVersion: 1,
      scope: scope.id,
      provider: PROVIDER,
      providerVersion: PROVIDER_VERSION,
      ...(resolved.locator.version === undefined ? {} : { revision: resolved.locator.version }),
      members: resolved.source.members.map((member) =>
        inventoryMember(member, resolved.planned, designSourceDigest(nodeDocuments(resolved, member)), (node, variant) => {
          const document = resolved.nodes.get(node);
          const thumbnail = thumbnails.get(node);
          return {
            locator: nodeLocator(scope.design.locator, node),
            selector: node,
            digest: designSourceDigest(document === undefined ? [] : [document]),
            ...(thumbnail === undefined ? {} : { thumbnail: writeThumbnail(options.root, scope.id, member.key, variant, thumbnail) }),
          };
        }),
      ),
    };
    if (scope.inventory === undefined) {
      throw new Error(`the request names no inventory path for ${scope.id}`);
    }
    writeJson(options.root, scope.inventory, inventory);
    options.log?.(`discovered ${String(inventory.members.length)} members for ${scope.id}`);
  }
}

/**
 * Renders both sides of every requested capture, judges them, and returns the
 * result entries. A variant without a design is `unavailable`; a flow's
 * recording walks its checkpoints in one session.
 *
 * @implements req.uifigma.c210537910fa
 * @implements req.designflows.eff9df900984
 */
export async function capture(request: UiAdapterRequest, options: AdapterOptions): Promise<UiResultEntry[]> {
  if (request.outputDir === undefined) {
    throw new Error("the capture request names no outputDir");
  }
  const scopes = new Map(request.scopes.map((scope) => [scope.id, scope]));
  const resolving = new Map<string, Promise<ResolvedScope>>();
  const entries: UiResultEntry[] = [];
  for (const wanted of request.captures ?? []) {
    const base: UiResultEntry = {
      capture: wanted.id,
      scope: wanted.scope,
      member: wanted.member,
      status: "error",
      inventoryDigest: wanted.inventoryDigest,
      designDigest: wanted.designDigest,
      inputDigest: wanted.inputDigest,
      revision: request.revision,
      environment: { ...wanted.environment, platform: wanted.environment.platform ?? "chromium" },
    };
    try {
      const scope = scopes.get(wanted.scope);
      if (scope === undefined) {
        throw new Error(`capture names unknown scope ${wanted.scope}`);
      }
      let resolved = resolving.get(scope.id);
      if (resolved === undefined) {
        resolved = resolveScope(scope, options);
        resolving.set(scope.id, resolved);
      }
      entries.push({ ...base, ...(await captureOne(options, request.outputDir, wanted, await resolved)) });
    } catch (error) {
      if (error instanceof FigmaUnavailableError || error instanceof ServiceUnavailableError) {
        throw error;
      }
      entries.push({ ...base, reason: (error as Error).message });
      options.log?.(`error      ${wanted.id}: ${(error as Error).message}`);
    }
  }
  return entries;
}

async function captureOne(options: AdapterOptions, outputDir: string, wanted: UiRequestCapture, resolved: ResolvedScope): Promise<Partial<UiResultEntry>> {
  const members = resolved.source.members;
  const member = members.find((candidate) => candidate.key === wanted.member);
  if (member === undefined) {
    throw new Error(`member ${wanted.member} is not in the mapping`);
  }
  const directory = path.join(outputDir, wanted.id);
  if (wanted.kind === "recording") {
    const steps = resolved.source.flow?.steps[wanted.variant];
    if (member.recordings?.includes(wanted.variant) !== true || steps === undefined) {
      throw new Error(`member ${wanted.member} records no journey in variant ${wanted.variant}`);
    }
    return recordJourney({
      root: options.root,
      directory,
      captureId: wanted.id,
      steps: steps.map((key) => {
        const implementation = members.find((candidate) => candidate.key === key)?.implementation;
        if (implementation?.kind !== "screen") {
          throw new Error(unmappedCheckpointReason(key));
        }
        const { route, ready, click } = implementation.implementation;
        return { key, route, ...(ready === undefined ? {} : { ready }), ...(click === undefined ? {} : { click }) };
      }),
      ...(resolved.source.flow?.user === undefined ? {} : { user: resolved.source.flow.user }),
      environment: wanted.environment,
      variant: wanted.variant,
      renderer: options.renderer,
      config: options.config,
      ...(options.log === undefined ? {} : { log: options.log }),
    });
  }
  if (wanted.kind !== "render") {
    throw new Error(`capture kind ${wanted.kind} is not supported; only render and recording`);
  }
  if (member.implementation === undefined) {
    throw new Error(unmappedCheckpointReason(member.key));
  }
  const judged = designToJudge(member.key, PROVIDER, memberVariants(member, resolved.planned).find((design) => design.variant === wanted.variant));
  if ("unavailable" in judged) {
    options.log?.(`unavailable ${wanted.id}: ${judged.unavailable}`);
    return { status: "unavailable", reason: judged.unavailable };
  }
  const expectedPath = (await options.figma.renders(resolved.locator, [judged.node])).get(judged.node);
  if (expectedPath === undefined) {
    throw new Error(`Figma rendered nothing for ${judged.node}`);
  }
  const expected = readFileSync(expectedPath);
  const { actual, tolerance } = await renderImplementation(member.implementation, expected, wanted.environment, wanted.variant, options.renderer, options.config);
  return judgeCapture({
    root: options.root,
    directory,
    captureId: wanted.id,
    expected,
    actual,
    kind: member.implementation.kind,
    tolerance,
    structureTolerance: options.config.tolerances.screenStructure,
    ...(options.log === undefined ? {} : { log: options.log }),
  });
}

/**
 * Runs one request end to end and returns the exit code: 0 when every capture
 * matched or a discovery was written, 1 otherwise, and 3 when Figma,
 * Storybook, or the app is unavailable.
 *
 * @implements req.uifigma.b8e6472a0a1e
 * @implements req.storybookinventory.f06ddef88155
 */
export async function runRequest(
  requestFile: string,
  root: string,
  log: (line: string) => void,
  env: NodeJS.ProcessEnv = process.env,
  renderer?: ImplementationRenderer,
): Promise<number> {
  const request = readUiRequest(root, requestFile);
  const config = loadFigmaAdapterConfig(root, env);
  const token = readFigmaToken(env);
  if (token === undefined) {
    log("Figma is unavailable: set FIGMA_TOKEN or FIGMA_ENV_FILE (default ~/.config/stele/figma.env)");
    return UNAVAILABLE;
  }
  if (request.operation === "capture") {
    const unreachable = await unreachableService(request.scopes.filter((scope) => scope.kind === "component-set" || scope.variants.length === 0 || scope.variants.some((variant) => variant.environment.platform !== "ios" && variant.environment.platform !== "android")).map((scope) => scope.kind), config);
    if (unreachable !== undefined) {
      log(unreachable);
      return UNAVAILABLE;
    }
  }
  const used = renderer ?? new Renderer({ hide: config.hide, busy: config.busy, configFile: configFileName, ...(config.signIn === undefined ? {} : { signIn: config.signIn }) });
  const options: AdapterOptions = { root, figma: new FigmaClient(token, path.join(root, config.cache)), renderer: used, config, log };
  try {
    if (request.operation === "discover") {
      await discover(request, options);
      return 0;
    }
    const captures = await capture(request, options);
    writeJson(root, request.result ?? "", { schemaVersion: 1, provider: PROVIDER, providerVersion: PROVIDER_VERSION, captures });
    return captures.every((entry) => entry.status === "matched") ? 0 : 1;
  } catch (error) {
    log((error as Error).message);
    return error instanceof FigmaUnavailableError || error instanceof ServiceUnavailableError ? UNAVAILABLE : 1;
  } finally {
    await used.close();
  }
}
