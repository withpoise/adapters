/**
 * A small Figma REST client for the Stele UI adapter: node documents and PNG renders of one pinned
 * file version, cached on disk so a rerun costs no API calls.
 *
 * The token comes from `FIGMA_TOKEN`, or from the env file `FIGMA_ENV_FILE` points at (default
 * `~/.config/stele/figma.env`, one `FIGMA_TOKEN=…` line). It is sent as a header only and never
 * written anywhere. `FIGMA_API_URL` replaces the API's address, for a proxy or a test double. The
 * Variables endpoints need an Enterprise plan, so design tokens are not fetched here.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const API = 'https://api.figma.com/v1';

/** The Figma API's address: `FIGMA_API_URL`, or Figma's own. */
export function figmaApiUrl(env: NodeJS.ProcessEnv = process.env): string {
  return (env.FIGMA_API_URL ?? API).replace(/\/$/, '');
}
/** Large frames time out when Figma renders many at once, so renders go in small batches. */
const RENDER_BATCH = 8;
const NODES_BATCH = 50;

export interface FigmaLocator {
  fileKey: string;
  /** The pinned file version (`version-id` in the URL); absent means the latest version. */
  version?: string;
}

/**
 * Reads a Figma design URL, such as
 * `https://www.figma.com/design/<key>/<name>?version-id=<version>`.
 */
export function parseFigmaLocator(locator: string): FigmaLocator {
  const url = new URL(locator);
  const match = /^\/(?:design|file)\/([0-9A-Za-z]{22,128})(?:\/|$)/.exec(url.pathname);
  if (url.hostname !== 'www.figma.com' || !match?.[1]) {
    throw new Error(`not a Figma design URL: ${locator}`);
  }
  const version = url.searchParams.get('version-id') ?? undefined;
  return version ? { fileKey: match[1], version } : { fileKey: match[1] };
}

/** The Figma node ID of a URL's `node-id` (`12-34`) or of an ID already in API form (`12:34`). */
export function normalizeNodeId(id: string): string {
  return id.replace('-', ':');
}

export function readFigmaToken(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (env.FIGMA_TOKEN) return env.FIGMA_TOKEN;
  const file = env.FIGMA_ENV_FILE ?? join(homedir(), '.config/stele/figma.env');
  if (!existsSync(file)) return undefined;
  const line = readFileSync(file, 'utf8')
    .split('\n')
    .find((candidate) => candidate.trim().startsWith('FIGMA_TOKEN='));
  const value = line
    ?.split('=')
    .slice(1)
    .join('=')
    .trim()
    .replace(/^['"]|['"]$/g, '');
  return value || undefined;
}

export class FigmaUnavailableError extends Error {}

export interface FigmaNode {
  id: string;
  name: string;
  type: string;
  children?: FigmaNode[];
  absoluteBoundingBox?: { x: number; y: number; width: number; height: number } | null;
  componentPropertyDefinitions?: Record<
    string,
    { type: string; defaultValue: unknown; variantOptions?: string[] }
  >;
  [key: string]: unknown;
}

export class FigmaClient {
  private readonly token: string;
  private readonly cacheDir: string;
  private readonly fetchImpl: typeof fetch;
  private readonly api: string;

  constructor(token: string, cacheDir: string, fetchImpl: typeof fetch = fetch, api: string = figmaApiUrl()) {
    this.token = token;
    this.cacheDir = cacheDir;
    this.fetchImpl = fetchImpl;
    this.api = api;
  }

  /** The node documents of `ids`, at `depth` below each node (all levels when omitted). */
  async nodes(
    locator: FigmaLocator,
    ids: readonly string[],
    depth?: number,
  ): Promise<Map<string, FigmaNode>> {
    const result = new Map<string, FigmaNode>();
    const missing: string[] = [];
    for (const id of new Set(ids.map(normalizeNodeId))) {
      const cached = this.readCache(locator, 'nodes', `${id}.d${depth ?? 'all'}.json`);
      if (cached) result.set(id, JSON.parse(cached.toString('utf8')) as FigmaNode);
      else missing.push(id);
    }
    for (let start = 0; start < missing.length; start += NODES_BATCH) {
      const batch = missing.slice(start, start + NODES_BATCH);
      const query = new URLSearchParams({ ids: batch.join(',') });
      if (depth !== undefined) query.set('depth', String(depth));
      if (locator.version) query.set('version', locator.version);
      const body = (await this.getJson(`/files/${locator.fileKey}/nodes?${query}`)) as {
        nodes: Record<string, { document: FigmaNode } | null>;
      };
      for (const id of batch) {
        const document = body.nodes[id]?.document;
        if (!document)
          throw new Error(`Figma node ${id} does not exist in file ${locator.fileKey}`);
        this.writeCache(
          locator,
          'nodes',
          `${id}.d${depth ?? 'all'}.json`,
          JSON.stringify(document),
        );
        result.set(id, document);
      }
    }
    return result;
  }

  /** PNG renders of `ids` at `scale`, as file paths in the cache; a node Figma cannot render is absent. */
  async renders(
    locator: FigmaLocator,
    ids: readonly string[],
    scale = 1,
  ): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    const missing: string[] = [];
    for (const id of new Set(ids.map(normalizeNodeId))) {
      const name = `${id.replace(':', '-')}@${scale}x.png`;
      if (this.readCache(locator, 'renders', name))
        result.set(id, this.cachePath(locator, 'renders', name));
      else missing.push(id);
    }
    for (let start = 0; start < missing.length; start += RENDER_BATCH) {
      await this.renderBatch(locator, missing.slice(start, start + RENDER_BATCH), scale, result);
    }
    return result;
  }

  /** Renders one batch; a batch Figma refuses (a render timeout) is split until single nodes. */
  private async renderBatch(
    locator: FigmaLocator,
    batch: readonly string[],
    scale: number,
    result: Map<string, string>,
    attempt = 0,
  ): Promise<void> {
    const query = new URLSearchParams({
      ids: batch.join(','),
      format: 'png',
      scale: String(scale),
    });
    if (locator.version) query.set('version', locator.version);
    let body: { err: string | null; images: Record<string, string | null> };
    try {
      body = (await this.getJson(`/images/${locator.fileKey}?${query}`)) as typeof body;
      if (body.err) throw new Error(body.err);
    } catch (error) {
      if (error instanceof FigmaUnavailableError) throw error;
      if (batch.length === 1) {
        if (attempt >= 2) throw error;
        return this.renderBatch(locator, batch, scale, result, attempt + 1);
      }
      const half = Math.ceil(batch.length / 2);
      await this.renderBatch(locator, batch.slice(0, half), scale, result);
      await this.renderBatch(locator, batch.slice(half), scale, result);
      return;
    }
    for (const id of batch) {
      // Figma answers null for a node it cannot render, such as a hidden one; the caller reports it.
      const url = body.images[id];
      if (!url) continue;
      const response = await this.fetchImpl(url);
      if (!response.ok)
        throw new Error(`downloading the render of ${id} failed: ${response.status}`);
      const name = `${id.replace(':', '-')}@${scale}x.png`;
      this.writeCache(locator, 'renders', name, Buffer.from(await response.arrayBuffer()));
      result.set(id, this.cachePath(locator, 'renders', name));
    }
  }

  private async getJson(path: string): Promise<unknown> {
    for (let attempt = 0; ; attempt += 1) {
      let response: Response;
      try {
        response = await this.fetchImpl(`${this.api}${path}`, {
          headers: { 'X-Figma-Token': this.token },
        });
      } catch (error) {
        throw new FigmaUnavailableError(`Figma is unreachable: ${(error as Error).message}`);
      }
      if (response.status === 429 && attempt < 5) {
        const seconds = Number(response.headers.get('retry-after') ?? 10);
        await new Promise((resolve) => setTimeout(resolve, Math.min(seconds, 60) * 1000));
        continue;
      }
      if (response.status === 401 || response.status === 403) {
        throw new FigmaUnavailableError(`Figma refused the token (${response.status})`);
      }
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 200);
        throw new Error(`Figma ${path.split('?')[0]} answered ${response.status}: ${detail}`);
      }
      return response.json();
    }
  }

  private cachePath(locator: FigmaLocator, kind: string, name: string): string {
    return join(this.cacheDir, locator.fileKey, locator.version ?? 'latest', kind, name);
  }

  private readCache(locator: FigmaLocator, kind: string, name: string): Buffer | undefined {
    // The latest version moves, so only a pinned version is served from the cache.
    if (!locator.version) return undefined;
    const path = this.cachePath(locator, kind, name);
    return existsSync(path) ? readFileSync(path) : undefined;
  }

  private writeCache(
    locator: FigmaLocator,
    kind: string,
    name: string,
    content: string | Buffer,
  ): void {
    const path = this.cachePath(locator, kind, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
}

/**
 * The digest of what a member's design is made of: the node documents with every box made relative
 * to the member's own node, so moving a frame around a page is not a change but editing it is.
 *
 * @implements req.uifigma.030ff307ca3d Digest a member position-independently
 */
export function designSourceDigest(nodes: readonly FigmaNode[]): string {
  const relative = (node: FigmaNode) => {
    const origin = node.absoluteBoundingBox ?? { x: 0, y: 0 };
    const strip = (value: unknown, key?: string): unknown => {
      if (Array.isArray(value)) return value.map((inner) => strip(inner));
      if (value && typeof value === 'object') {
        const record = value as Record<string, unknown>;
        if (
          (key === 'absoluteBoundingBox' || key === 'absoluteRenderBounds') &&
          typeof record.x === 'number'
        ) {
          return { ...record, x: record.x - origin.x, y: (record.y as number) - origin.y };
        }
        const entries = Object.entries(record)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([inner, content]) => [inner, strip(content, inner)]);
        return Object.fromEntries(entries);
      }
      return value;
    };
    return strip(node);
  };
  return `sha256:${createHash('sha256')
    .update(JSON.stringify(nodes.map(relative)))
    .digest('hex')}`;
}
