// The Stele UI adapter with Figma as the design provider: Storybook renders
// components and the running app renders screens. Stele writes a
// UiAdapterRequestV1 and runs `stele-ui-figma --request <path>`; the adapter
// writes an inventory per scope (discover) or a result manifest (capture).
// Stele never compares pixels: this adapter decides `matched` or
// `mismatched` with the kit's judgement.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  readUiRequest,
  UNAVAILABLE,
  type UiAdapterInventory,
  type UiAdapterRequest,
  type UiRequestScope,
  type UiResultEntry,
  writeJson,
} from "@stele/adapter-kit";
import {
  type ImplementationRenderer,
  judgeCapture,
  Renderer,
  renderImplementation,
  ServiceUnavailableError,
  unreachableService,
} from "@stele/web-capture";
import { configFileName, type FigmaAdapterConfig, loadFigmaAdapterConfig } from "./config.ts";
import {
  designSourceDigest,
  FigmaClient,
  type FigmaLocator,
  FigmaUnavailableError,
  normalizeNodeId,
  parseFigmaLocator,
  readFigmaToken,
} from "./figma.ts";
import { type ComponentMember, type Mapping, memberFigmaNodes, readMapping, type ScreenMember } from "./mapping.ts";

export type { ImplementationRenderer } from "@stele/web-capture";
/** Storybook or the app is unavailable; shared with @stele/web-capture. */
export { ServiceUnavailableError as ProviderUnavailableError } from "@stele/web-capture";

export const PROVIDER = "figma";
export const PROVIDER_VERSION = "1.0.0";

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

function variantsOf(mapping: Mapping, member: ComponentMember | ScreenMember, scope: UiRequestScope): Record<string, ["render"]> {
  const planned = scope.variants.map((variant) => variant.key);
  const frames = memberFigmaNodes(mapping, member);
  const keys = "*" in frames ? planned : planned.filter((key) => key in frames);
  return Object.fromEntries(keys.map((key) => [key, ["render"]]));
}

/**
 * Writes each scope's inventory: one member per mapping entry, digested from
 * its Figma nodes.
 *
 * @implements req.uifigma.030ff307ca3d
 */
export async function discover(request: UiAdapterRequest, options: AdapterOptions): Promise<void> {
  for (const scope of request.scopes) {
    const locator = scopeLocator(scope);
    const mapping = readMapping(options.root, scope.entrypoint.ref);
    const ids = mapping.members.flatMap((member) => Object.values(memberFigmaNodes(mapping, member)));
    const nodes = await options.figma.nodes(locator, ids);
    const inventory: UiAdapterInventory = {
      schemaVersion: 1,
      scope: scope.id,
      provider: PROVIDER,
      providerVersion: PROVIDER_VERSION,
      ...(locator.version === undefined ? {} : { revision: locator.version }),
      members: mapping.members.map((member) => {
        const sources = Object.values(memberFigmaNodes(mapping, member)).map((id) => {
          const node = nodes.get(normalizeNodeId(id));
          if (node === undefined) {
            throw new Error(`member ${member.key}: Figma node ${id} is missing`);
          }
          return node;
        });
        return {
          key: member.key,
          kind: mapping.kind === "components" ? "component" : "screen",
          title: member.title,
          sourceDigest: designSourceDigest(sources),
          variants: variantsOf(mapping, member, scope),
        };
      }),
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
 * result entries.
 *
 * @implements req.uifigma.c210537910fa
 */
export async function capture(request: UiAdapterRequest, options: AdapterOptions): Promise<UiResultEntry[]> {
  if (request.outputDir === undefined) {
    throw new Error("the capture request names no outputDir");
  }
  const scopes = new Map(request.scopes.map((scope) => [scope.id, scope]));
  const mappings = new Map<string, Mapping>();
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
      environment: { ...wanted.environment, platform: "chromium" },
    };
    try {
      const scope = scopes.get(wanted.scope);
      if (scope === undefined) {
        throw new Error(`capture names unknown scope ${wanted.scope}`);
      }
      if (wanted.kind !== "render") {
        throw new Error(`capture kind ${wanted.kind} is not supported; only render`);
      }
      const locator = scopeLocator(scope);
      const mapping = mappings.get(scope.id) ?? readMapping(options.root, scope.entrypoint.ref);
      mappings.set(scope.id, mapping);
      entries.push({ ...base, ...(await captureOne(options, request.outputDir, wanted, locator, mapping)) });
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

async function captureOne(
  options: AdapterOptions,
  outputDir: string,
  wanted: NonNullable<UiAdapterRequest["captures"]>[number],
  locator: FigmaLocator,
  mapping: Mapping,
): Promise<Partial<UiResultEntry>> {
  const member = mapping.members.find((candidate) => candidate.key === wanted.member);
  if (member === undefined) {
    throw new Error(`member ${wanted.member} is not in the mapping`);
  }
  const frames = memberFigmaNodes(mapping, member);
  const node = frames[wanted.variant] ?? frames["*"];
  if (node === undefined) {
    throw new Error(`member ${wanted.member} has no Figma frame for variant ${wanted.variant}`);
  }
  const expectedPath = (await options.figma.renders(locator, [node])).get(normalizeNodeId(node));
  if (expectedPath === undefined) {
    throw new Error(`Figma rendered nothing for ${node}`);
  }
  const expected = readFileSync(expectedPath);
  const components = mapping.kind === "components";
  const { actual, tolerance } = await renderImplementation(
    components ? { kind: "component", implementation: member as ComponentMember } : { kind: "screen", implementation: member as ScreenMember },
    expected,
    wanted.environment,
    wanted.variant,
    options.renderer,
    options.config,
  );
  return judgeCapture({
    root: options.root,
    directory: path.join(outputDir, wanted.id),
    captureId: wanted.id,
    expected,
    actual,
    kind: components ? "component" : "screen",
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
    const unreachable = await unreachableService(request.scopes.map((scope) => scope.kind), config);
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
