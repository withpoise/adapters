// A component set derived from Storybook, with designs linked to Paper nodes.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { discover } from "../src/adapter.ts";
import { nodeDigest } from "../src/digest.ts";
import { artboard, FILE_ID, fixture, scope, shot } from "./fixtures.ts";

// @verifies scn.storybookinventory.bad67674fd97.unit
test("links a story to the Paper artboard its parameters name, digested from Paper's read tools", async () => {
  const nodes = { "7-0": artboard(20, 10, "#fece1f", shot(20, 10, [254, 206, 31])) };
  const { root, options, paper } = fixture({ kind: "storybook", index: { dir: "storybook-static" }, parameters: { file: "stories.json" } }, nodes);
  mkdirSync(path.join(root, "storybook-static"));
  writeFileSync(
    path.join(root, "storybook-static/index.json"),
    JSON.stringify({ v: 5, entries: { "atoms-badge--default": { type: "story", id: "atoms-badge--default", title: "Atoms/Badge", name: "Default", importPath: "./badge.stories.tsx" } } }),
  );
  writeFileSync(
    path.join(root, "stories.json"),
    JSON.stringify({ stories: { "atoms-badge--default": { parameters: { design: { type: "link", url: `https://app.paper.design/file/${FILE_ID}`, node: "7-0" } } } } }),
  );
  const digest = paper.digest(["7-0"]);
  await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("component-set", [{ key: "storybook", environment: {} }], digest)] }, options);
  const [badge] = JSON.parse(readFileSync(path.join(root, "artifacts/ui/inventories/scope.json"), "utf8")).members;
  assert.equal(badge.kind, "story");
  assert.deepEqual(badge.designs.storybook, { locator: scope("component-set", [], digest).design.locator, selector: "7-0", digest: nodeDigest({ id: "7-0", ...nodes["7-0"] }) });
  assert.ok(paper.calls.some((call) => call.startsWith("nodes") && call.includes("7-0")));
  writeFileSync(path.join(root, "stories.json"), JSON.stringify({ stories: { "atoms-badge--default": { parameters: { design: { url: "https://app.paper.design/file/01OTHERPAPERFILE0000000000", node: "7-0" } } } } }));
  await assert.rejects(
    discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("component-set", [{ key: "storybook", environment: {} }], digest)] }, options),
    /story atoms-badge--default links Paper file 01OTHERPAPERFILE0000000000, not the scope's file/,
  );
});
