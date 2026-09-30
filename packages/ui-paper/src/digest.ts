// The digests that stand in for the file version Paper does not keep: a
// node's content, a member's nodes, and a scope's mapped design. Where a node
// sits on the canvas is not content; everything inside it is.
import { createHash } from "node:crypto";
import type { NodeContent } from "./paper.ts";

/** CSS that places a node rather than draws it; removed from the digested node itself. */
export const PLACEMENT = new Set(["position", "left", "top", "right", "bottom", "inset", "translate", "transform"]);

/** JSON with object keys sorted and no whitespace, so equal content serializes equally. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, inner]) => inner !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, inner]) => `${JSON.stringify(key)}:${canonicalJson(inner)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function sha256(text: string): string {
  return `sha256:${createHash("sha256").update(text).digest("hex")}`;
}

/** Splits `a: 1, b: "x, y", c: f(1, 2)` at its top-level commas. */
function splitEntries(body: string): string[] {
  const entries: string[] = [];
  let depth = 0;
  let quote: string | undefined;
  let start = 0;
  for (let index = 0; index < body.length; index += 1) {
    const character = body[index];
    if (quote !== undefined) {
      if (character === "\\") index += 1;
      else if (character === quote) quote = undefined;
    } else if (character === '"' || character === "'" || character === "`") quote = character;
    else if (character === "(" || character === "{" || character === "[") depth += 1;
    else if (character === ")" || character === "}" || character === "]") depth -= 1;
    else if (character === "," && depth === 0) {
      entries.push(body.slice(start, index));
      start = index + 1;
    }
  }
  entries.push(body.slice(start));
  return entries.map((entry) => entry.trim()).filter((entry) => entry !== "");
}

/**
 * The JSX with its line endings normalized and the placement removed from the
 * root element's inline style; descendants keep theirs, as layout is content.
 */
export function normalizeJsx(jsx: string): string {
  const text = jsx.replace(/\r\n?/g, "\n").trim();
  const open = /^\s*<[A-Za-z][^>]*?style=\{\{/.exec(text);
  if (open === null) {
    return text;
  }
  const bodyStart = open.index + open[0].length;
  let depth = 2;
  let end = bodyStart;
  for (; end < text.length && depth > 0; end += 1) {
    if (text[end] === "{") depth += 1;
    else if (text[end] === "}") depth -= 1;
  }
  const bodyEnd = end - 2;
  const kept = splitEntries(text.slice(bodyStart, bodyEnd)).filter((entry) => {
    const key = /^["']?([A-Za-z-]+)["']?\s*:/.exec(entry)?.[1];
    return key === undefined || !PLACEMENT.has(key);
  });
  return `${text.slice(0, bodyStart)} ${kept.join(", ")} ${text.slice(bodyEnd)}`;
}

/**
 * A node's content digest: its size, its computed styles without placement,
 * and its normalized JSX. Moving the node on the canvas keeps it; editing or
 * resizing the node changes it.
 *
 * @implements req.uipaper.daadb23d639a Digest a member position-independently
 */
export function nodeDigest(node: NodeContent): string {
  const styles = Object.fromEntries(Object.entries(node.styles).filter(([key]) => !PLACEMENT.has(key)));
  return sha256(canonicalJson({ size: { width: node.width, height: node.height }, styles, jsx: normalizeJsx(node.jsx) }));
}

/** A member's source digest over its node per variant (`*` for a component). */
export function memberSourceDigest(nodesByVariant: Readonly<Record<string, string>>, digests: ReadonlyMap<string, string>): string {
  return sha256(
    canonicalJson(
      Object.fromEntries(
        Object.entries(nodesByVariant).map(([variant, id]) => {
          const digest = digests.get(id);
          if (digest === undefined) {
            throw new Error(`Paper node ${id} was not read`);
          }
          return [variant, digest];
        }),
      ),
    ),
  );
}

/**
 * A scope's design digest: every node its mapping names, by content, and for
 * a flow each variant's artboards in order. It is what a plan records as
 * `design.digest`, since Paper has no version to pin.
 *
 * @implements req.uipaper.3d53df04113f
 * @implements req.designflows.77565e8b0db3
 */
export function designDigest(fileId: string, digests: ReadonlyMap<string, string>, flows?: Readonly<Record<string, readonly string[]>>): string {
  return sha256(canonicalJson({ provider: "paper", file: fileId, nodes: Object.fromEntries(digests), ...(flows === undefined ? {} : { flows }) }));
}
