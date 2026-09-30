// The Stele UI adapter with Paper as the design provider: Storybook renders
// components and the running app renders screens. Stele writes a
// UiAdapterRequestV1 and runs `stele-ui-paper --request <path>`; the adapter
// writes an inventory per scope (discover) or a result manifest (capture).
// Stele never compares pixels: this adapter decides `matched` or
// `mismatched` with the kit's judgement.
import path from "node:path";
import {
  pngSize,
  readUiRequest,
  UNAVAILABLE,
  type UiAdapterInventory,
  type UiAdapterRequest,
  type UiRequestCapture,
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
import { configFileName, loadPaperAdapterConfig, type PaperAdapterConfig } from "./config.ts";
import { designDigest, memberSourceDigest, nodeDigest } from "./digest.ts";
import { PaperUnavailableError, resolveRelay, StdioRelayEndpoint } from "./endpoint.ts";
import { type ComponentMember, type Mapping, mappingNodes, memberPaperNodes, readMapping, type ScreenMember } from "./mapping.ts";
import { type NodeContent, PaperClient, type PaperDesign, type PaperLocator, parsePaperLocator } from "./paper.ts";

export const PROVIDER = "paper";
export const PROVIDER_VERSION = "1.0.0";

export interface AdapterOptions {
  root: string;
  paper: PaperDesign;
  renderer: ImplementationRenderer;
  config: PaperAdapterConfig;
  log?: (line: string) => void;
}

/**
 * The Paper file of a scope; another provider, or a locator that is not a
 * Paper file URL, is refused.
 *
 * @implements req.uipaper.3d53df04113f
 */
export function scopeLocator(scope: UiRequestScope): PaperLocator {
  if (scope.design.provider !== PROVIDER) {
    throw new Error(`scope ${scope.id} uses provider ${scope.design.provider}, not ${PROVIDER}`);
  }
  return parsePaperLocator(scope.design.locator);
}

/** What Paper says a mapped design is now: each node's content and digest, and the design digest. */
export interface DesignState {
  locator: PaperLocator;
  mapping: Mapping;
  contents: Map<string, NodeContent>;
  digests: Map<string, string>;
  digest: string;
}

/** Reads every node a mapping names and digests them. */
export async function readDesign(paper: PaperDesign, locator: PaperLocator, mapping: Mapping): Promise<DesignState> {
  const ids = mappingNodes(mapping);
  const contents = await paper.nodes(locator.fileId, ids);
  const digests = new Map<string, string>();
  for (const id of [...ids].sort()) {
    const content = contents.get(id);
    if (content === undefined) {
      throw new Error(`Paper node ${id} is missing from file ${locator.fileId}`);
    }
    digests.set(id, nodeDigest(content));
  }
  return { locator, mapping, contents, digests, digest: designDigest(locator.fileId, digests) };
}

/** The design digest a plan records for a locator and a mapping, as `stele-ui-paper digest` prints it. */
export async function currentDesignDigest(paper: PaperDesign, locator: string, mapping: Mapping): Promise<string> {
  return (await readDesign(paper, parsePaperLocator(locator), mapping)).digest;
}

function variantsOf(mapping: Mapping, member: ComponentMember | ScreenMember, scope: UiRequestScope): Record<string, ["render"]> {
  const planned = scope.variants.map((variant) => variant.key);
  const nodes = memberPaperNodes(mapping, member);
  const keys = "*" in nodes ? planned : planned.filter((key) => key in nodes);
  return Object.fromEntries(keys.map((key) => [key, ["render"]]));
}

/**
 * Writes each scope's inventory: one member per mapping entry, digested from
 * its Paper nodes' content. A design that changed since the plan is still
 * discovered; the log names both digests.
 *
 * @implements req.uipaper.daadb23d639a
 */
export async function discover(request: UiAdapterRequest, options: AdapterOptions): Promise<void> {
  for (const scope of request.scopes) {
    const locator = scopeLocator(scope);
    const mapping = readMapping(options.root, scope.entrypoint.ref);
    const design = await readDesign(options.paper, locator, mapping);
    const inventory: UiAdapterInventory = {
      schemaVersion: 1,
      scope: scope.id,
      provider: PROVIDER,
      providerVersion: PROVIDER_VERSION,
      revision: design.digest,
      members: mapping.members.map((member) => ({
        key: member.key,
        kind: mapping.kind === "components" ? "component" : "screen",
        title: member.title,
        sourceDigest: memberSourceDigest(memberPaperNodes(mapping, member), design.digests),
        variants: variantsOf(mapping, member, scope),
      })),
    };
    if (scope.inventory === undefined) {
      throw new Error(`the request names no inventory path for ${scope.id}`);
    }
    writeJson(options.root, scope.inventory, inventory);
    options.log?.(`discovered ${String(inventory.members.length)} members for ${scope.id}`);
    if (design.digest !== scope.design.digest) {
      options.log?.(`the Paper design of ${scope.id} is ${design.digest}; the plan records ${scope.design.digest}`);
    }
  }
}

/**
 * Renders both sides of every requested capture, judges them, and returns the
 * result entries. A scope whose design changed since the plan gets errors
 * that report the current design digest.
 *
 * @implements req.uipaper.6e04be1ba8e7
 */
export async function capture(request: UiAdapterRequest, options: AdapterOptions): Promise<UiResultEntry[]> {
  if (request.outputDir === undefined) {
    throw new Error("the capture request names no outputDir");
  }
  const scopes = new Map(request.scopes.map((scope) => [scope.id, scope]));
  const designs = new Map<string, Promise<DesignState>>();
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
      let reading = designs.get(scope.id);
      if (reading === undefined) {
        reading = readDesign(options.paper, locator, readMapping(options.root, scope.entrypoint.ref));
        designs.set(scope.id, reading);
      }
      const design = await reading;
      if (design.digest !== scope.design.digest) {
        entries.push({
          ...base,
          designDigest: design.digest,
          reason: `the Paper design changed since the plan: it is ${design.digest}, the plan records ${scope.design.digest}; run stele ui discover and record the new digest`,
        });
        options.log?.(`error      ${wanted.id}: the Paper design changed since the plan`);
        continue;
      }
      entries.push({ ...base, ...(await captureOne(options, request.outputDir, wanted, design)) });
    } catch (error) {
      if (error instanceof PaperUnavailableError || error instanceof ServiceUnavailableError) {
        throw error;
      }
      entries.push({ ...base, reason: (error as Error).message });
      options.log?.(`error      ${wanted.id}: ${(error as Error).message}`);
    }
  }
  return entries;
}

async function captureOne(options: AdapterOptions, outputDir: string, wanted: UiRequestCapture, design: DesignState): Promise<Partial<UiResultEntry>> {
  const { mapping } = design;
  const member = mapping.members.find((candidate) => candidate.key === wanted.member);
  if (member === undefined) {
    throw new Error(`member ${wanted.member} is not in the mapping`);
  }
  const nodes = memberPaperNodes(mapping, member);
  const node = nodes[wanted.variant] ?? nodes["*"];
  if (node === undefined) {
    throw new Error(`member ${wanted.member} has no Paper node for variant ${wanted.variant}`);
  }
  const expected = await expectedImage(options.paper, design, node);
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
 * Paper's screenshot of a node at scale 1, only as a PNG of the node's size:
 * another image type, or a smaller image Paper capped, cannot be judged.
 *
 * @implements req.uipaper.6e04be1ba8e7 Report a render it cannot judge
 */
export async function expectedImage(paper: PaperDesign, design: DesignState, node: string): Promise<Buffer> {
  const shot = await paper.screenshot(design.locator.fileId, node);
  const signature = shot.data.subarray(0, 8).toString("latin1");
  if (shot.mimeType !== "image/png" || signature !== "\x89PNG\r\n\x1a\n") {
    throw new Error(`Paper answered the screenshot of ${node} as ${shot.mimeType}, not a PNG; it cannot be judged`);
  }
  const size = pngSize(shot.data);
  const content = design.contents.get(node);
  if (content !== undefined && (Math.abs(size.width - Math.round(content.width)) > 1 || Math.abs(size.height - Math.round(content.height)) > 1)) {
    throw new Error(
      `Paper's screenshot of ${node} is ${String(size.width)}×${String(size.height)}, not the node's ${String(Math.round(content.width))}×${String(Math.round(content.height))}; Paper capped it`,
    );
  }
  return shot.data;
}

/**
 * Starts the configured relay, wraps it in a read-only client, and asks Paper
 * for one file: the relay answers its handshake even while Paper Desktop is
 * closed, so only a tool call shows whether Paper is there.
 */
export async function connect(root: string, config: PaperAdapterConfig, env: NodeJS.ProcessEnv): Promise<PaperClient> {
  const relay = resolveRelay(env, config.relay === undefined ? undefined : path.resolve(root, config.relay));
  if (relay === undefined) {
    throw new PaperUnavailableError("no Paper relay: install Paper Desktop, or set STELE_UI_PAPER_RELAY or paper.relay");
  }
  const client = new PaperClient(await StdioRelayEndpoint.start(relay, env));
  try {
    await client.call("list_files", { limit: 1 });
  } catch (error) {
    await client.close();
    throw error;
  }
  return client;
}

/**
 * Whether Paper answers a read tool: 0 when it does, 3 when the relay is
 * missing or Paper Desktop is not running.
 *
 * @implements req.uipaper.98599a73cfae
 */
export async function status(root: string, log: (line: string) => void, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  let client: PaperClient | undefined;
  try {
    client = await connect(root, loadPaperAdapterConfig(root, env), env);
    log("Paper is available");
    return 0;
  } catch (error) {
    log(`Paper is unavailable: ${(error as Error).message}`);
    return error instanceof PaperUnavailableError ? UNAVAILABLE : 1;
  } finally {
    await client?.close();
  }
}

/**
 * Runs one request end to end and returns the exit code: 0 when every capture
 * matched or a discovery was written, 1 otherwise, and 3 when Paper,
 * Storybook, or the app is unavailable.
 *
 * @implements req.uipaper.98599a73cfae
 */
export async function runRequest(
  requestFile: string,
  root: string,
  log: (line: string) => void,
  env: NodeJS.ProcessEnv = process.env,
  renderer?: ImplementationRenderer,
): Promise<number> {
  const request = readUiRequest(root, requestFile);
  const config = loadPaperAdapterConfig(root, env);
  let paper: PaperClient | undefined;
  const used =
    renderer ?? new Renderer({ hide: config.hide, busy: config.busy, configFile: configFileName, ...(config.signIn === undefined ? {} : { signIn: config.signIn }) });
  try {
    paper = await connect(root, config, env);
    if (request.operation === "capture") {
      const unreachable = await unreachableService(
        request.scopes.map((scope) => scope.kind),
        config,
      );
      if (unreachable !== undefined) {
        log(unreachable);
        return UNAVAILABLE;
      }
    }
    const options: AdapterOptions = { root, paper, renderer: used, config, log };
    if (request.operation === "discover") {
      await discover(request, options);
      return 0;
    }
    const captures = await capture(request, options);
    writeJson(root, request.result ?? "", { schemaVersion: 1, provider: PROVIDER, providerVersion: PROVIDER_VERSION, captures });
    return captures.every((entry) => entry.status === "matched") ? 0 : 1;
  } catch (error) {
    const unavailable = error instanceof PaperUnavailableError || error instanceof ServiceUnavailableError;
    log(unavailable ? `unavailable: ${(error as Error).message}` : (error as Error).message);
    return unavailable ? UNAVAILABLE : 1;
  } finally {
    await used.close();
    await paper?.close();
  }
}
