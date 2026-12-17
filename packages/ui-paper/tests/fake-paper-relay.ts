#!/usr/bin/env node
// A stand-in for Paper Desktop's relay (`paper mcp`) in tests: it speaks
// newline-delimited JSON-RPC over stdio like the real relay and answers
// Paper's read tools, in the shapes Paper answers them, from a design file.
//
//   FAKE_PAPER_DESIGN  a JSON design: { files: [{ id, name, open, listedAs? }], listing?, notRunning?, limitReached?,
//                      nodes: { <id>: { width, height, worldX?, worldY?, name?, page?, hidden?, styles, jsx,
//                      image?: { mimeType, base64 } } } }
//                      `listing` is the Paper version played: "current" (default) lists files with
//                      `list_resources`, "legacy" only with `list_files`, "none" with neither; a file
//                      `listedAs` "folder" is listed as a folder of its ID, "none" is not listed.
//   FAKE_PAPER_LOG     a file each request is appended to, one JSON line each
import { appendFileSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";

// Paper Desktop 0.5.15's tool list, as recorded (fixtures/paper-0.5.15-tools.json).
const recordedTools = (JSON.parse(readFileSync(new URL("fixtures/paper-0.5.15-tools.json", import.meta.url), "utf8")) as { tools: object[] }).tools;

interface FakeNode {
  width: number | null;
  height: number | null;
  worldX?: number;
  worldY?: number;
  name?: string;
  page?: string;
  hidden?: boolean;
  styles?: Record<string, unknown>;
  jsx?: string;
  image?: { mimeType: string; base64: string };
}

interface FakeDesign {
  files: { id: string; name: string; open?: boolean; listedAs?: "file" | "folder" | "none" }[];
  listing?: "current" | "legacy" | "none";
  notRunning?: boolean;
  limitReached?: boolean;
  nodes: Record<string, FakeNode>;
}

if (process.argv[2] !== "mcp") {
  process.stderr.write("usage: paper mcp\n");
  process.exit(2);
}

const design = JSON.parse(readFileSync(process.env["FAKE_PAPER_DESIGN"] ?? "", "utf8")) as FakeDesign;
const logFile = process.env["FAKE_PAPER_LOG"];

function send(message: object): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

const text = (value: string) => ({ type: "text", text: value });
const json = (value: unknown) => text(JSON.stringify(value, null, 2));
const failure = (message: string) => ({ content: [text(message)], isError: true });

// Argument names from Paper Desktop tools/list. Keep the legacy listing for fallback tests.
const allowedKeys: Record<string, string[]> = {
  list_resources: ["limit", "includeArchived", "parentId"],
  list_files: ["limit"],
  open_file: ["fileId", "pageId"],
  get_basic_info: ["fileId", "pageId"],
  get_node_info: ["fileId", "nodeIds"],
  get_computed_styles: ["fileId", "nodeIds"],
  get_jsx: ["fileId", "nodeId", "styles", "includeRootPositioning", "expandInstances"],
  get_screenshot: ["fileId", "nodeId", "scale", "region"],
};

function call(name: string, args: Record<string, unknown>): object {
  if (design.notRunning === true) {
    return failure("Paper Desktop isn't running. Tell the user to open it, then end your turn. Don't launch Paper Desktop yourself.");
  }
  if (design.limitReached === true) {
    return failure("Weekly MCP limit reached. It resets in 3 days. Upgrade to Paper Pro to continue.");
  }
  for (const key of Object.keys(args)) {
    if (!allowedKeys[name]?.includes(key)) return failure(`Invalid arguments for tool ${name}: Unrecognized key: "${key}"`);
  }
  const listing = design.listing ?? "current";
  if (name === "list_resources" || name === "list_files") {
    // As Paper answers a tool it does not have.
    if ((name === "list_resources" && listing !== "current") || (name === "list_files" && listing !== "legacy")) {
      return failure(`Unknown tool: ${name}`);
    }
    if (name === "list_files") {
      return { content: [json({ teamId: "team_fake", teamName: "Fake team", files: design.files.map(({ id, name: title, open }) => ({ id, name: title, open })), count: design.files.length })] };
    }
    const resources = design.files
      .filter((file) => file.listedAs !== "none")
      .map((file) =>
        file.listedAs === "folder"
          ? { id: file.id, name: file.name, type: "folder", updatedAt: 1790000000000, createdAt: 1790000000000 }
          : { id: file.id, name: file.name, type: "file", parentId: "folder_fake", updatedAt: 1790000000000, createdAt: 1790000000000, ...(file.open === true ? { open: true } : {}) },
      );
    return { content: [json({ teamId: "team_fake", teamName: "Fake team", resources, count: resources.length })] };
  }
  const file = design.files.find((candidate) => candidate.id === args["fileId"]);
  if (file === undefined) {
    return failure(`File ${String(args["fileId"])} not found`);
  }
  const header = json({ file: { id: file.id, name: file.name }, contentHash: { tokens: "811c9dc5" } });
  const node = (id: unknown) => design.nodes[String(id)];
  switch (name) {
    case "open_file":
      file.open = true;
      return { content: [header, json({ fileName: file.name })] };
    case "get_basic_info": {
      const artboards = Object.entries(design.nodes).map(([id, found]) => ({ id, name: id, width: found.width, height: found.height }));
      return {
        content: [
          header,
          json({ fileName: file.name, pageName: "Page 1", pageId: "p-1-0", url: `https://app.paper.design/file/${file.id}/p-1-0`, rootNodeId: "root_node_p-1-0", nodeCount: artboards.length + 1, artboardCount: artboards.length, artboards, pages: [{ id: "p-1-0", name: "Page 1", isActive: true }], fontFamilies: [], tokens: { items: [] } }),
        ],
      };
    }
    case "get_node_info": {
      const ids = args["nodeIds"];
      if (!Array.isArray(ids) || ids.length !== 1 || typeof ids[0] !== "string") return failure("Expected one node ID in nodeIds");
      const nodeId = ids[0];
      const rootOf = /^root_node_(.+)$/.exec(nodeId)?.[1];
      if (rootOf !== undefined) {
        const childIds = Object.entries(design.nodes)
          .filter(([, found]) => found.page === rootOf)
          .map(([id]) => id);
        return { content: [header, json({ nodes: [{ id: nodeId, name: "Page", component: "Root", width: null, height: null, worldX: null, worldY: null, isVisible: true, childIds, childCount: childIds.length }] })] };
      }
      const found = node(nodeId);
      if (found === undefined) return failure(`Node ${nodeId} not found`);
      return {
        content: [
          header,
          json({ nodes: [{ id: nodeId, name: found.name ?? "Artboard", component: "Frame", width: found.width, height: found.height, worldX: found.worldX ?? 0, worldY: found.worldY ?? 0, x: found.worldX ?? 0, y: found.worldY ?? 0, isVisible: found.hidden !== true, isLocked: false, parentId: `root_node_${found.page ?? "p-1-0"}`, childIds: [], childCount: 0, artboardId: nodeId, textContent: null }] }),
        ],
      };
    }
    case "get_computed_styles":
      return { content: [header, json({ styles: Object.fromEntries(((args["nodeIds"] as string[] | undefined) ?? []).map((id) => [id, node(id)?.styles ?? {}])) })] };
    case "get_jsx": {
      const found = node(args["nodeId"]);
      if (found === undefined) return failure(`Node ${String(args["nodeId"])} not found`);
      return { content: [header, text(found.jsx ?? "")] };
    }
    case "get_screenshot": {
      const found = node(args["nodeId"]);
      if (found?.image === undefined) return failure(`Cannot screenshot node ${String(args["nodeId"])}`);
      return { content: [header, { type: "image", data: found.image.base64, mimeType: found.image.mimeType }] };
    }
    default:
      return failure(`the fake relay does not serve ${name}`);
  }
}

for await (const line of createInterface({ input: process.stdin })) {
  if (line.trim() === "") continue;
  const message = JSON.parse(line) as { id?: number; method: string; params?: { name?: string; arguments?: Record<string, unknown> } };
  if (logFile !== undefined) {
    appendFileSync(logFile, `${JSON.stringify({ method: message.method, name: message.params?.name, arguments: message.params?.arguments })}\n`);
  }
  if (message.id === undefined) continue;
  if (message.method === "initialize") {
    send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "paper-desktop", version: "0.0.1" } } });
  } else if (message.method === "tools/list") {
    send({ jsonrpc: "2.0", id: message.id, result: { tools: recordedTools } });
  } else if (message.method === "tools/call") {
    send({ jsonrpc: "2.0", id: message.id, result: call(message.params?.name ?? "", message.params?.arguments ?? {}) });
  } else {
    send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: `unknown method ${message.method}` } });
  }
}
