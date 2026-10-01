// A flow's checkpoints as Figma orders them: the visible frames of a section
// or page in reading order, or the frames a prototype's connections reach
// from a flow starting point.
import { readingOrder } from "@jensvansteen/stele-adapter-kit";
import type { DesignFrame } from "@jensvansteen/stele-web-capture";
import { type FigmaLocator, type FigmaNode, normalizeNodeId } from "./figma.ts";
import type { FigmaFlowSource } from "./mapping.ts";

/** The Figma side a flow needs: node documents at a depth. */
export interface FlowDesign {
  nodes: (locator: FigmaLocator, ids: readonly string[], depth?: number) => Promise<Map<string, FigmaNode>>;
}

const FRAMES = new Set(["FRAME", "COMPONENT", "INSTANCE"]);

/** The visible frames directly inside a section or page. */
async function childFrames(figma: FlowDesign, locator: FigmaLocator, parentId: string): Promise<FigmaNode[]> {
  const id = normalizeNodeId(parentId);
  const parent = (await figma.nodes(locator, [id], 1)).get(id);
  if (parent === undefined) {
    throw new Error(`Figma node ${id} does not exist`);
  }
  return (parent.children ?? []).filter((child) => FRAMES.has(child.type) && child.visible !== false && child.absoluteBoundingBox != null);
}

/**
 * The frames of a section or page, in reading order.
 *
 * @implements req.designflows.e090fe6590c6
 */
export async function canvasFrames(figma: FlowDesign, locator: FigmaLocator, parentId: string): Promise<DesignFrame[]> {
  const frames = await childFrames(figma, locator, parentId);
  const boxes = frames.map((frame) => ({ id: frame.id, name: frame.name, x: frame.absoluteBoundingBox?.x ?? 0, y: frame.absoluteBoundingBox?.y ?? 0, width: frame.absoluteBoundingBox?.width ?? 0, height: frame.absoluteBoundingBox?.height ?? 0 }));
  return readingOrder(boxes).map(({ id, name }) => ({ id, name }));
}

interface Action {
  type?: string;
  destinationId?: string | null;
  navigation?: string;
}

/** The frames a node and its descendants navigate to or open as an overlay, in document order. */
export function destinations(node: FigmaNode): string[] {
  const found: string[] = [];
  const visit = (current: FigmaNode): void => {
    const legacy = current["transitionNodeID"];
    if (typeof legacy === "string") found.push(normalizeNodeId(legacy));
    for (const interaction of (current["interactions"] ?? current["reactions"] ?? []) as { actions?: Action[]; action?: Action }[]) {
      for (const action of interaction.actions ?? (interaction.action === undefined ? [] : [interaction.action])) {
        if (action.type === "NODE" && typeof action.destinationId === "string" && (action.navigation === "NAVIGATE" || action.navigation === "OVERLAY")) {
          found.push(normalizeNodeId(action.destinationId));
        }
      }
    }
    for (const child of current.children ?? []) visit(child);
  };
  visit(node);
  return [...new Set(found)];
}

/**
 * The frames a prototype's connections reach from its starting point, in path
 * order. Back links are ignored; a frame with more than one new destination
 * needs `via` to choose one.
 *
 * @implements req.designflows.669f2da7882f
 */
export async function prototypeFrames(figma: FlowDesign, locator: FigmaLocator, source: { page: string; start: string; via?: Record<string, string> }): Promise<DesignFrame[]> {
  const pageId = normalizeNodeId(source.page);
  const page = (await figma.nodes(locator, [pageId], 1)).get(pageId);
  if (page === undefined) {
    throw new Error(`Figma page ${pageId} does not exist`);
  }
  const onPage = new Map((await childFrames(figma, locator, pageId)).map((frame) => [frame.id, frame]));
  const starts = (page["flowStartingPoints"] ?? []) as { nodeId: string; name: string }[];
  const start = starts.find((point) => point.name === source.start || normalizeNodeId(point.nodeId) === normalizeNodeId(source.start));
  if (start === undefined) {
    throw new Error(`page ${pageId} has no prototype starting point ${source.start}; it has ${starts.map((point) => point.name).join(", ") || "none"}`);
  }
  const via = new Map(Object.entries(source.via ?? {}).map(([from, to]) => [normalizeNodeId(from), normalizeNodeId(to)]));
  const path: DesignFrame[] = [];
  let current: string | undefined = normalizeNodeId(start.nodeId);
  while (current !== undefined) {
    const frame = onPage.get(current);
    if (frame === undefined) {
      throw new Error(`prototype destination ${current} is not a visible frame on page ${pageId}`);
    }
    path.push({ id: frame.id, name: frame.name });
    const document = (await figma.nodes(locator, [frame.id])).get(frame.id) ?? frame;
    const visited = new Set(path.map((step) => step.id));
    const next = destinations(document).filter((id) => !visited.has(id));
    const chosen = via.get(frame.id);
    if (chosen !== undefined) {
      if (!next.includes(chosen)) {
        throw new Error(`via chooses ${chosen} after frame "${frame.name}" (${frame.id}), which does not link to it; it links to ${next.join(", ") || "nothing new"}`);
      }
      current = chosen;
    } else if (next.length > 1) {
      const names = next.map((id) => `"${onPage.get(id)?.name ?? id}" (${id})`);
      throw new Error(`prototype frame "${frame.name}" (${frame.id}) branches to ${names.join(" and ")}; choose one with via`);
    } else {
      current = next[0];
    }
  }
  return path;
}

/** One variant's frames, from whichever source the mapping names. */
export function sourceFrames(figma: FlowDesign, locator: FigmaLocator, source: FigmaFlowSource): Promise<DesignFrame[]> {
  if ("prototype" in source) {
    return prototypeFrames(figma, locator, source.prototype);
  }
  return canvasFrames(figma, locator, "section" in source ? source.section : source.page);
}
