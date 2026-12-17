// Paper's side of the adapter: its file locators and a client that calls
// Paper's read tools only, through any `PaperEndpoint`.
import { SCREENSHOT_SCALE } from "./image.ts";
import { type PaperEndpoint, PaperUnavailableError, saysPaperIsUnavailable } from "./endpoint.ts";

/**
 * The tools the adapter may call. Every other tool, and every tool that
 * writes to a design or to the user's disk (Paper marks `export` read-only
 * although it saves files), is refused before it is sent. `open_file`, which
 * Paper marks read-only, opens a file that is not open and never switches
 * pages.
 *
 * @implements req.papermcptools.e0243c71e506
 */
export const READ_TOOLS: ReadonlySet<string> = new Set([
  "list_resources",
  "list_files",
  "open_file",
  "get_basic_info",
  "get_node_info",
  "get_children",
  "get_tree_summary",
  "get_screenshot",
  "get_jsx",
  "get_computed_styles",
  "get_tokens",
]);

/**
 * Tools that only older Paper versions offer: `list_resources` replaced
 * `list_files`. The adapter asks for one only when the relay does not know
 * its successor.
 */
export const RETIRED_TOOLS: ReadonlySet<string> = new Set(["list_files"]);

export interface PaperLocator {
  fileId: string;
  /** The page in the URL, for people; node IDs are unique in a file, so it is not used to read. */
  pageId?: string;
}

const LOCATOR = /^\/file\/([0-9A-Za-z]{6,64})(?:\/([0-9A-Za-z_-]+))?\/?$/;

/** Reads a Paper file URL, `https://app.paper.design/file/<fileId>[/<pageId>]`, the form Paper reports. */
export function parsePaperLocator(locator: string): PaperLocator {
  let url: URL;
  try {
    url = new URL(locator);
  } catch {
    throw new Error(`not a Paper file URL: ${locator}`);
  }
  const match = LOCATOR.exec(url.pathname);
  if (url.protocol !== "https:" || url.hostname !== "app.paper.design" || match?.[1] === undefined) {
    throw new Error(`not a Paper file URL (https://app.paper.design/file/<file id>): ${locator}`);
  }
  return match[2] === undefined ? { fileId: match[1] } : { fileId: match[1], pageId: match[2] };
}

/** What a node's digest is made of, as Paper answers it. */
export interface NodeContent {
  id: string;
  width: number;
  height: number;
  /** The node's computed CSS. */
  styles: Record<string, unknown>;
  /** The node and its descendants as JSX with inline styles. */
  jsx: string;
}

export interface Screenshot {
  data: Buffer;
  mimeType: string;
}

/** A top-level node of a page, with its place on the canvas. */
export interface PageFrame {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
}

/** The Paper side a discovery and a capture need; `PaperClient` reads Paper, tests replace it. */
export interface PaperDesign {
  nodes: (fileId: string, ids: readonly string[]) => Promise<Map<string, NodeContent>>;
  /** The top-level nodes (artboards) of a page, in Paper's order. */
  frames: (fileId: string, pageId: string) => Promise<PageFrame[]>;
  /** A JPEG screenshot of a node, at `scale` (by default the scale expected images are judged from). */
  screenshot: (fileId: string, nodeId: string, scale?: number) => Promise<Screenshot>;
  close: () => Promise<void>;
}

/** A file Paper lists, and whether it is open as a desktop tab. */
interface ListedFile {
  id: string;
  open?: boolean;
}

/** An entry of `list_resources`: a file or a folder, a folder having no `open` flag. */
interface ListedResource extends ListedFile {
  type?: string;
}

/** Whether an error is Paper's answer that it has no such tool ("Unknown tool: list_files"). */
function saysToolIsUnknown(error: unknown, tool: string): boolean {
  const message = error instanceof Error ? error.message : "";
  return message.includes(tool) && /unknown tool|tool .*not found|not found.*tool/i.test(message);
}

/** What `get_node_info` answers about a node. */
interface NodeInfo {
  name?: string;
  width?: number | null;
  height?: number | null;
  worldX?: number | null;
  worldY?: number | null;
  isVisible?: boolean;
  childIds?: string[];
}

interface ContentItem {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
}

/** A tool's answer without Paper's file header, which it checked names the requested file. */
interface ToolAnswer {
  items: ContentItem[];
}

function textOf(items: readonly ContentItem[]): string {
  return items
    .filter((item) => item.type === "text")
    .map((item) => item.text ?? "")
    .join("\n");
}

function parseJson(text: string, tool: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`Paper answered ${tool} with text that is not JSON: ${text.slice(0, 200)}`);
  }
}

/**
 * Paper through one endpoint: read tools only, each file-scoped answer checked
 * against the file it was asked about.
 *
 * @implements req.uipaper.133cc0ba787f Call only Paper's read tools
 */
export class PaperClient implements PaperDesign {
  private readonly endpoint: PaperEndpoint;
  private readonly opened = new Set<string>();
  private readonly infos = new Map<string, NodeInfo>();
  private listed: ListedFile[] | undefined;

  constructor(endpoint: PaperEndpoint) {
    this.endpoint = endpoint;
  }

  /** Calls one of `READ_TOOLS`; any other tool is refused and never sent. */
  async call(tool: string, args: Record<string, unknown>): Promise<ToolAnswer> {
    if (!READ_TOOLS.has(tool)) {
      throw new Error(`refusing to call Paper's ${tool}: the adapter calls only Paper's read tools`);
    }
    const answer = (await this.endpoint.request("tools/call", { name: tool, arguments: args })) as { content?: ContentItem[]; isError?: boolean };
    const content = answer.content ?? [];
    // File-scoped tools answer a header, {"file": {"id", "name"}, "contentHash": …}, before the payload, errors included.
    const [first, ...rest] = content;
    const headed = first?.type === "text" && first.text?.includes('"contentHash"') === true;
    const items = headed ? rest : content;
    const text = textOf(items);
    if (saysPaperIsUnavailable(text)) {
      throw new PaperUnavailableError(text.split("\n")[0] ?? text);
    }
    if (answer.isError === true) {
      throw new Error(`Paper's ${tool} failed: ${text}`);
    }
    if (headed) {
      const header = parseJson(first.text ?? "", tool) as { file?: { id?: string } };
      const requested = args["fileId"];
      if (typeof requested === "string" && header.file?.id !== requested) {
        throw new Error(`Paper answered ${tool} for file ${header.file?.id ?? "(none)"}, not ${requested}`);
      }
    }
    return { items };
  }

  /**
   * The files Paper lists, which also shows whether Paper answers; the
   * listing is kept, so an adapter run asks for it once. Paper lists them with
   * `list_resources`, files and folders under `resources`; a Paper that does
   * not know it is asked `list_files`. Folders are never files.
   *
   * @implements req.papermcptools.ffb0eab92941
   */
  async files(): Promise<ListedFile[]> {
    if (this.listed === undefined) {
      this.listed = await this.listFiles();
    }
    return this.listed;
  }

  private async listFiles(): Promise<ListedFile[]> {
    try {
      const answer = parseJson(textOf((await this.call("list_resources", { limit: 200 })).items), "list_resources") as { resources?: ListedResource[] };
      return (answer.resources ?? []).filter((resource) => resource.type === undefined || resource.type === "file").map(({ id, open }) => (open === undefined ? { id } : { id, open }));
    } catch (error) {
      if (!saysToolIsUnknown(error, "list_resources")) {
        throw error;
      }
    }
    try {
      const answer = parseJson(textOf((await this.call("list_files", { limit: 200 })).items), "list_files") as { files?: ListedFile[] };
      return answer.files ?? [];
    } catch (error) {
      if (saysToolIsUnknown(error, "list_files")) {
        throw new Error("Paper knows neither list_resources nor list_files, so the adapter cannot tell which files Paper has open; update stele-ui-paper for this Paper version");
      }
      throw error;
    }
  }

  /** Opens the file in Paper Desktop when it is not open; reads go to open files. */
  async ensureOpen(fileId: string): Promise<void> {
    if (this.opened.has(fileId)) {
      return;
    }
    if ((await this.files()).find((file) => file.id === fileId)?.open !== true) {
      await this.call("open_file", { fileId });
    }
    this.opened.add(fileId);
  }

  /** @implements req.papermcptools.20469fe09455 Read measured nodes through current Paper tools */
  async nodes(fileId: string, ids: readonly string[]): Promise<Map<string, NodeContent>> {
    await this.ensureOpen(fileId);
    const unique = [...new Set(ids)];
    const result = new Map<string, NodeContent>();
    if (unique.length === 0) {
      return result;
    }
    const styles = parseJson(textOf((await this.call("get_computed_styles", { fileId, nodeIds: unique })).items), "get_computed_styles") as {
      styles?: Record<string, Record<string, unknown>>;
    };
    for (const id of unique) {
      const info = await this.info(fileId, id);
      if (typeof info.width !== "number" || typeof info.height !== "number") {
        throw new Error(`Paper has not measured node ${id}: open its page in Paper Desktop`);
      }
      const jsx = textOf((await this.call("get_jsx", { fileId, nodeId: id, styles: "inline" })).items);
      result.set(id, { id, width: info.width, height: info.height, styles: styles.styles?.[id] ?? {}, jsx });
    }
    return result;
  }

  /** A node's `get_node_info`, read once per run. */
  private async info(fileId: string, nodeId: string): Promise<NodeInfo> {
    const key = `${fileId} ${nodeId}`;
    const known = this.infos.get(key);
    if (known !== undefined) {
      return known;
    }
    const { items } = await this.call("get_node_info", { fileId, nodeIds: [nodeId] });
    const answer = parseJson(textOf(items), "get_node_info") as { nodes?: (NodeInfo & { id: string })[] };
    const info = answer.nodes?.find((node) => node.id === nodeId);
    if (info === undefined) {
      throw new Error(`Paper returned no information for node ${nodeId}`);
    }
    this.infos.set(key, info);
    return info;
  }

  /**
   * The artboards of a page: the children of its root node, `root_node_<page>`,
   * each with its place on the canvas.
   *
   * @implements req.designflows.e090fe6590c6
   */
  async frames(fileId: string, pageId: string): Promise<PageFrame[]> {
    await this.ensureOpen(fileId);
    const root = await this.info(fileId, `root_node_${pageId}`);
    const frames: PageFrame[] = [];
    for (const id of root.childIds ?? []) {
      const info = await this.info(fileId, id);
      const { worldX, worldY, width, height } = info;
      if (typeof worldX !== "number" || typeof worldY !== "number" || typeof width !== "number" || typeof height !== "number") {
        throw new Error(`Paper has not placed artboard ${id} of page ${pageId}: open the page in Paper Desktop`);
      }
      frames.push({ id, name: info.name ?? id, x: worldX, y: worldY, width, height, visible: info.isVisible !== false });
    }
    return frames;
  }

  async screenshot(fileId: string, nodeId: string, scale: number = SCREENSHOT_SCALE): Promise<Screenshot> {
    await this.ensureOpen(fileId);
    const { items } = await this.call("get_screenshot", { fileId, nodeId, scale });
    const image = items.find((item) => item.type === "image");
    if (image?.data === undefined) {
      throw new Error(`Paper answered no image for node ${nodeId}: ${textOf(items).slice(0, 200)}`);
    }
    return { data: Buffer.from(image.data, "base64"), mimeType: image.mimeType ?? "application/octet-stream" };
  }

  close(): Promise<void> {
    return this.endpoint.close();
  }
}
