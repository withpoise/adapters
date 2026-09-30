import assert from "node:assert/strict";
import { test } from "node:test";
import { canonicalJson, designDigest, memberSourceDigest, nodeDigest, normalizeJsx } from "../src/digest.ts";
import type { NodeContent } from "../src/paper.ts";

function node(left: number, top: number, label: string, width = 100): NodeContent {
  return {
    id: "1-0",
    width,
    height: 50,
    styles: { position: "absolute", left: `${String(left)}px`, top: `${String(top)}px`, width: `${String(width)}px`, backgroundColor: "rgb(27, 153, 139)" },
    jsx: `<div style={{ position: "absolute", left: ${String(left)}, top: ${String(top)}, width: ${String(width)}, backgroundColor: "rgb(27, 153, 139)" }}>\r\n  <span style={{ position: "absolute", left: 8, fontFamily: "Inter, sans-serif" }}>${label}</span>\r\n</div>\n`,
  };
}

// @verifies scn.uipaper.b0a5f85f95cf.unit
test("keeps a member's digest when its artboard moves on the canvas and changes it when its text or size changes", () => {
  const member = (content: NodeContent) => memberSourceDigest({ "*": "1-0" }, new Map([["1-0", nodeDigest(content)]]));
  const original = member(node(0, 0, "Label"));
  assert.equal(member(node(900, -40, "Label")), original);
  assert.notEqual(member(node(0, 0, "Continue")), original);
  assert.notEqual(member(node(0, 0, "Label", 120)), original);
  assert.match(original, /^sha256:[0-9a-f]{64}$/);
});

test("removes placement from the root element only and normalizes line endings", () => {
  const jsx = normalizeJsx(node(12, 34, "A").jsx);
  assert.doesNotMatch(jsx, /left: 12|top: 34/);
  assert.equal((jsx.match(/position/g) ?? []).length, 1);
  assert.match(jsx, /left: 8/);
  assert.match(jsx, /backgroundColor: "rgb\(27, 153, 139\)"/);
  assert.doesNotMatch(jsx, /\r/);
  assert.equal(normalizeJsx("<svg/>"), "<svg/>");
});

test("serializes canonically and digests a design over its file and nodes", () => {
  assert.equal(canonicalJson({ b: 1, a: [{ d: 2, c: undefined }] }), '{"a":[{"d":2}],"b":1}');
  const digests = new Map([["1-0", "sha256:a"]]);
  assert.notEqual(designDigest("F1", digests), designDigest("F2", digests));
  assert.equal(designDigest("F1", digests), designDigest("F1", new Map(digests)));
  assert.throws(() => memberSourceDigest({ desktop: "9-9" }, digests), /9-9 was not read/);
});
