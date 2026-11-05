// The Stele UI adapter with Paper as the design provider: Storybook renders
// components and stories, and the running app renders screens and flow
// checkpoints and records flow journeys. Stele writes a UiAdapterRequestV1
// and runs `stele-ui-paper --request <path>`; the adapter writes an
// inventory per scope (discover) or a result manifest (capture). Stele never
// compares pixels: this adapter decides `matched` or `mismatched` with the
// kit's judgement.
import path from "node:path";
import {
  designToJudge,
  readUiRequest,
  thumbnailFromPng,
  thumbnailPng,
  UNAVAILABLE,
  type UiAdapterInventory,
  type UiAdapterRequest,
  type UiRequestCapture,
  type UiRequestScope,
  type UiResultEntry,
  readingOrder,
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
  parseWebCaptureConfig,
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
import { decode } from "jpeg-js";
import { configFileName, loadPaperAdapterConfig, type PaperAdapterConfig } from "./config.ts";
import { designDigest, memberSourceDigest, nodeDigest } from "./digest.ts";
import { PaperUnavailableError, resolveRelay, StdioRelayEndpoint } from "./endpoint.ts";
import { CappedScreenshotError, expectedPng, screenshotScale } from "./image.ts";
import { checkMappingFits, type Mapping, memberPaperNodes, NODE, readMapping } from "./mapping.ts";
import { type NodeContent, PaperClient, type PaperDesign, type PaperLocator, parsePaperLocator } from "./paper.ts";

export const PROVIDER = "paper";
export const PROVIDER_VERSION = "1.1.0";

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

/**
 * The Paper nodes a story's `parameters.design` links, per variant: entries
 * whose URL is the scope's Paper file and whose `node` names the node. A link
 * to another Paper file is refused.
 *
 * @implements req.storybookinventory.decdde738e0e
 */
export function paperStoryNodes(story: string, design: unknown, planned: readonly string[], locator: PaperLocator, log?: (line: string) => void): Record<string, string> {
  const nodes: Record<string, string> = {};
  for (const [variant, link] of Object.entries(designLinks(design, planned))) {
    let file: PaperLocator;
    try {
      file = parsePaperLocator(link.url ?? "");
    } catch {
      continue;
    }
    if (file.fileId !== locator.fileId) {
      throw new Error(`story ${story} links Paper file ${file.fileId}, not the scope's file ${locator.fileId}`);
    }
    if (typeof link.node !== "string" || !NODE.test(link.node)) {
      log?.(`story ${story}: its ${variant === "*" ? "" : `${variant} `}design link names no node; it is left without a design`);
      continue;
    }
    nodes[variant] = link.node;
  }
  return nodes;
}

/** What Paper says a mapped design is now: its members, each node's content and digest, and the design digest. */
export interface DesignState {
  locator: PaperLocator;
  mapping: Mapping;
  planned: string[];
  source: MemberSource;
  contents: Map<string, NodeContent>;
  digests: Map<string, string>;
  /** A flow's artboards per variant, in reading order. */
  flows?: Record<string, string[]>;
  digest: string;
}

/** What reading a design needs besides Paper: the project, for Storybook-derived members. */
export interface DesignContext {
  paper: PaperDesign;
  root: string;
  config: PaperAdapterConfig;
  renderer?: ImplementationRenderer;
  log?: (line: string) => void;
}

/**
 * A page's visible artboards in reading order.
 *
 * @implements req.designflows.e090fe6590c6
 */
export async function pageFrames(paper: PaperDesign, fileId: string, pageId: string): Promise<DesignFrame[]> {
  const frames = (await paper.frames(fileId, pageId)).filter((frame) => frame.visible);
  return readingOrder(frames).map(({ id, name }) => ({ id, name }));
}

async function memberSource(context: DesignContext, locator: PaperLocator, mapping: Mapping, planned: readonly string[]): Promise<{ source: MemberSource; flows?: Record<string, string[]> }> {
  switch (mapping.kind) {
    case "components":
    case "screens":
      return {
        source: {
          members: mapping.members.map(
            (member): DesignMember => ({
              key: member.key,
              kind: mapping.kind === "components" ? "component" : "screen",
              title: member.title,
              nodes: memberPaperNodes(mapping, member),
              notApplicable: member.notApplicable ?? {},
              implementation: mapping.kind === "components" ? { kind: "component", implementation: member as never } : { kind: "screen", implementation: member as never },
            }),
          ),
        },
      };
    case "flow": {
      const frames = new Map<string, DesignFrame[]>();
      for (const [variant, source] of Object.entries(mapping.sources)) {
        frames.set(variant, await pageFrames(context.paper, locator.fileId, source.page));
      }
      const flows = Object.fromEntries([...frames].map(([variant, list]) => [variant, list.map((frame) => frame.id)]));
      return { source: buildFlow(mapping, planned, frames), flows };
    }
    case "storybook": {
      const stories = selectStories(await readStorybookIndex(context.root, mapping.index, context.config), mapping.include, mapping.exclude);
      if (context.renderer === undefined && (mapping.parameters ?? "preview") === "preview") {
        throw new Error("reading story parameters from the Storybook preview needs a renderer");
      }
      const designs = context.renderer === undefined ? new Map<string, unknown>() : await readStoryDesigns(context.root, mapping, context.config, context.renderer);
      return {
        source: {
          members: storyMembers(
            stories,
            (story) => paperStoryNodes(story.id, designs.get(story.id), planned, locator, context.log),
            mapping.members,
            (override) => (override.paper === undefined ? undefined : { "*": override.paper.node, ...(override.paper.variants ?? {}) }),
          ),
        },
      };
    }
  }
}

/**
 * Reads what a mapping makes of the design: its members, every node they and
 * a flow's pages name, and their digests.
 */
export async function readDesign(context: DesignContext, locator: PaperLocator, mapping: Mapping, planned: readonly string[]): Promise<DesignState> {
  const { source, flows } = await memberSource(context, locator, mapping, planned);
  const ids = [...new Set([...memberNodes(source.members), ...Object.values(flows ?? {}).flat()])];
  const contents = await context.paper.nodes(locator.fileId, ids);
  const digests = new Map<string, string>();
  for (const id of [...ids].sort()) {
    const content = contents.get(id);
    if (content === undefined) {
      throw new Error(`Paper node ${id} is missing from file ${locator.fileId}`);
    }
    digests.set(id, nodeDigest(content));
  }
  return {
    locator,
    mapping,
    planned: [...planned],
    source,
    contents,
    digests,
    ...(flows === undefined ? {} : { flows }),
    digest: designDigest(locator.fileId, digests, flows),
  };
}

/**
 * The design digest a plan records for a locator and a mapping, as
 * `stele-ui-paper digest` prints it; `planned` matters only for a storybook
 * mapping whose links name variants.
 */
export async function currentDesignDigest(paper: PaperDesign, locator: string, mapping: Mapping, planned: readonly string[] = [], context: Partial<DesignContext> = {}): Promise<string> {
  const flowVariants = mapping.kind === "flow" ? Object.keys(mapping.sources) : planned;
  const full: DesignContext = { root: process.cwd(), config: parsePaperAdapterConfigDefaults(), ...context, paper };
  return (await readDesign(full, parsePaperLocator(locator), mapping, flowVariants)).digest;
}

function parsePaperAdapterConfigDefaults(): PaperAdapterConfig {
  return parseWebCaptureConfig({}, process.env, configFileName);
}

/** Reads a scope's design, refusing a mapping that does not fit it. */
export async function resolveScope(scope: UiRequestScope, context: DesignContext): Promise<DesignState> {
  const locator = scopeLocator(scope);
  const mapping = readMapping(context.root, scope.entrypoint.ref);
  checkMappingFits(mapping, scope);
  const planned = scope.variants.map((variant) => variant.key);
  if (mapping.kind === "flow") {
    const problems = flowPlanProblems(mapping, planned);
    if (problems.length > 0) {
      throw new Error(`the flow mapping does not fit its scope:\n${problems.join("\n")}`);
    }
  }
  return readDesign(context, locator, mapping, planned);
}

/**
 * Thumbnails of every node a member declares as a design, from Paper's JPEG
 * screenshot at scale 1 reduced with the box filter; a failed screenshot is
 * logged and leaves its design without a thumbnail.
 *
 * @implements req.designcoveragedata.56346c25cd7d
 */
export async function paperThumbnails(design: DesignState, width: number, options: AdapterOptions): Promise<Map<string, Buffer>> {
  const thumbnails = new Map<string, Buffer>();
  for (const id of memberNodes(design.source.members)) {
    try {
      const shot = await options.paper.screenshot(design.locator.fileId, id, 1);
      if (shot.mimeType === "image/jpeg") {
        const decoded = decode(shot.data, { useTArray: true, formatAsRGBA: true });
        thumbnails.set(id, thumbnailPng(decoded, width));
      } else {
        thumbnails.set(id, thumbnailFromPng(shot.data, width));
      }
    } catch (error) {
      if (error instanceof PaperUnavailableError) {
        throw error;
      }
      options.log?.(`the thumbnail of ${id} failed: ${(error as Error).message}`);
    }
  }
  return thumbnails;
}

/**
 * Writes each scope's inventory: one member per mapping entry, story, or flow
 * checkpoint, digested from its Paper nodes' content, with every planned
 * variant listed and its design declared. A design that changed since the
 * plan is still discovered; the log names both digests.
 *
 * @implements req.uipaper.daadb23d639a
 * @implements req.designcoveragedata.3785b7237b9a
 * @implements req.designcoveragedata.b62cbe019f2a
 * @implements req.designflows.88d38762b983
 * @implements req.storybookinventory.d560525f2596
 */
export async function discover(request: UiAdapterRequest, options: AdapterOptions): Promise<void> {
  for (const scope of request.scopes) {
    const design = await resolveScope(scope, options);
    const thumbnails = options.config.thumbnails === undefined ? new Map<string, Buffer>() : await paperThumbnails(design, options.config.thumbnails.width, options);
    const inventory: UiAdapterInventory = {
      schemaVersion: 1,
      scope: scope.id,
      provider: PROVIDER,
      providerVersion: PROVIDER_VERSION,
      revision: design.digest,
      members: design.source.members.map((member) =>
        inventoryMember(member, design.planned, memberSourceDigest(member.nodes, design.digests), (node, variant) => {
          const thumbnail = thumbnails.get(node);
          return {
            locator: scope.design.locator,
            selector: node,
            digest: design.digests.get(node) ?? "",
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
    if (design.digest !== scope.design.digest) {
      options.log?.(`the Paper design of ${scope.id} is ${design.digest}; the plan records ${scope.design.digest}`);
    }
  }
}

/**
 * Renders both sides of every requested capture, judges them, and returns the
 * result entries. A scope whose design changed since the plan gets errors
 * that report the current design digest; a variant without a design is
 * `unavailable`; a flow's recording walks its checkpoints in one session.
 *
 * @implements req.uipaper.6e04be1ba8e7
 * @implements req.designflows.eff9df900984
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
      environment: { ...wanted.environment, platform: wanted.environment.platform ?? "chromium" },
    };
    try {
      const scope = scopes.get(wanted.scope);
      if (scope === undefined) {
        throw new Error(`capture names unknown scope ${wanted.scope}`);
      }
      let reading = designs.get(scope.id);
      if (reading === undefined) {
        reading = resolveScope(scope, options);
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
  const members = design.source.members;
  const member = members.find((candidate) => candidate.key === wanted.member);
  if (member === undefined) {
    throw new Error(`member ${wanted.member} is not in the mapping`);
  }
  const directory = path.join(outputDir, wanted.id);
  if (wanted.kind === "recording") {
    const steps = design.source.flow?.steps[wanted.variant];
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
      ...(design.source.flow?.user === undefined ? {} : { user: design.source.flow.user }),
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
  const judged = designToJudge(member.key, PROVIDER, memberVariants(member, design.planned).find((variant) => variant.variant === wanted.variant));
  if ("unavailable" in judged) {
    options.log?.(`unavailable ${wanted.id}: ${judged.unavailable}`);
    return { status: "unavailable", reason: judged.unavailable };
  }
  const expected = await expectedImage(options.paper, design, judged.node);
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
 * Paper's screenshot of a node, which Paper answers only as a JPEG, at scale
 * 2 downscaled with a box filter to the node's size as a PNG, or at scale 1
 * for a node too wide for Paper to return at scale 2. A scale-2 screenshot
 * Paper capped anyway is taken again at scale 1. Another image type, or an
 * image Paper capped even at scale 1, cannot be judged.
 *
 * @implements req.uipaper.6e04be1ba8e7 Report a render it cannot judge
 */
export async function expectedImage(paper: PaperDesign, design: DesignState, node: string): Promise<Buffer> {
  const content = design.contents.get(node);
  if (content === undefined) {
    throw new Error(`Paper node ${node} was not read`);
  }
  const scale = screenshotScale(content);
  try {
    return expectedPng(await paper.screenshot(design.locator.fileId, node, scale), content, scale);
  } catch (error) {
    if (scale === 1 || !(error instanceof CappedScreenshotError)) {
      throw error;
    }
    return expectedPng(await paper.screenshot(design.locator.fileId, node, 1), content, 1);
  }
}

/**
 * Starts the configured relay, wraps it in a read-only client, and lists
 * Paper's files once: the relay answers its handshake even while Paper
 * Desktop is closed, so only a tool call shows whether Paper is there.
 */
export async function connect(root: string, config: PaperAdapterConfig, env: NodeJS.ProcessEnv): Promise<PaperClient> {
  const relay = resolveRelay(env, config.relay === undefined ? undefined : path.resolve(root, config.relay));
  if (relay === undefined) {
    throw new PaperUnavailableError("no Paper relay: install Paper Desktop, or set STELE_UI_PAPER_RELAY or paper.relay");
  }
  const client = new PaperClient(await StdioRelayEndpoint.start(relay, env));
  try {
    await client.files();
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
        request.scopes.filter((scope) => scope.kind === "component-set" || scope.variants.length === 0 || scope.variants.some((variant) => variant.environment.platform !== "ios" && variant.environment.platform !== "android")).map((scope) => scope.kind),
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
