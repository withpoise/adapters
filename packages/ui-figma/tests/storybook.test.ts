// A component set derived from Storybook: members from its index, designs
// from each story's `parameters.design`, and an unavailable Storybook.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { UNAVAILABLE } from "@jensvansteen/stele-adapter-kit";
import { discover, runRequest } from "../src/adapter.ts";
import { designFixture, frameNode, scope, storybookIndex } from "./fixtures.ts";

const FILE = "https://www.figma.com/design/k5vPlsiL0SB46JiL4mNBPz/Design-system";

function project(designs: Record<string, unknown>) {
  const mapping = { kind: "storybook", index: { dir: "storybook-static" }, parameters: { file: "stories.json" } };
  const documents = ["10:1", "10:2", "10:3"].map((id, index) => frameNode(id, `Frame ${id}`, index * 200, 0));
  const fixture = designFixture(mapping, documents);
  mkdirSync(path.join(fixture.root, "storybook-static"));
  writeFileSync(path.join(fixture.root, "storybook-static/index.json"), JSON.stringify(storybookIndex(["atoms-badge--default", "atoms-button--default", "atoms-card--default"])));
  writeFileSync(path.join(fixture.root, "stories.json"), JSON.stringify({ v: 3, stories: Object.fromEntries(Object.entries(designs).map(([id, design]) => [id, { id, parameters: { design } }])) }));
  return fixture;
}

const light = { key: "light", environment: {} };
const dark = { key: "dark", environment: {} };

// @verifies scn.storybookinventory.c3d1ed841aef.unit
test("links stories to the Figma nodes their parameters name, per variant", async () => {
  const { root, options } = project({
    "atoms-badge--default": { type: "figma", url: `${FILE}?node-id=10-1` },
    "atoms-button--default": [
      { name: "light", type: "figma", url: `${FILE}?node-id=10-2` },
      { name: "dark", type: "figspec", url: `https://www.figma.com/file/k5vPlsiL0SB46JiL4mNBPz/Old-name?node-id=10:3` },
    ],
  });
  await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("component-set", [light, dark])] }, options);
  const members = JSON.parse(readFileSync(path.join(root, "artifacts/ui/inventories/scope.json"), "utf8")).members;
  assert.deepEqual(
    members.map((member: { key: string; kind: string; variants: object; designs?: Record<string, { selector: string }> }) => [
      member.key,
      member.kind,
      member.variants,
      Object.fromEntries(Object.entries(member.designs ?? {}).map(([variant, design]) => [variant, design.selector])),
    ]),
    [
      ["atoms-badge--default", "story", { light: ["render"], dark: ["render"] }, { light: "10:1", dark: "10:1" }],
      ["atoms-button--default", "story", { light: ["render"], dark: ["render"] }, { light: "10:2", dark: "10:3" }],
      ["atoms-card--default", "story", { light: ["render"], dark: ["render"] }, {}],
    ],
  );
});

// @verifies scn.storybookinventory.00dc4d18783b.unit
test("refuses a story linking another Figma file", async () => {
  const { options } = project({ "atoms-badge--default": { type: "figma", url: "https://www.figma.com/design/OtherFileKey0000000000000/Other?node-id=1-1" } });
  await assert.rejects(
    discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("component-set", [light])] }, options),
    /story atoms-badge--default links Figma file OtherFileKey0000000000000, not the scope's file k5vPlsiL0SB46JiL4mNBPz/,
  );
});

// @verifies scn.storybookinventory.c7c0c0857d69.unit
test("exits with 3 and writes no inventory when Storybook does not answer during discovery", async () => {
  const { root } = designFixture({ kind: "storybook", index: { url: true } }, []);
  writeFileSync(path.join(root, "mappings/map.json"), JSON.stringify({ kind: "storybook", index: { url: true } }));
  writeFileSync(path.join(root, "request.json"), JSON.stringify({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("component-set", [light])] }));
  const lines: string[] = [];
  const code = await runRequest("request.json", root, (line) => lines.push(line), { FIGMA_TOKEN: "t", STELE_UI_STORYBOOK_URL: "http://127.0.0.1:9" });
  assert.equal(code, UNAVAILABLE);
  assert.match(lines.join("\n"), /storybook is unavailable at http:\/\/127.0.0.1:9/);
  assert.equal(existsSync(path.join(root, "artifacts/ui/inventories/scope.json")), false);
});
