import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { type Mapping, mappingProblems, memberFigmaNodes, readMapping } from "../src/mapping.ts";

test("reports keys Stele would refuse, duplicates, and screens without a frame", () => {
  const mapping: Mapping = {
    kind: "screens",
    members: [
      { key: "Orders", title: "Orders", route: "/orders", figma: { desktop: "1:2" } },
      { key: "login", title: "Login", route: "login", figma: {} },
      { key: "login", title: " ", route: "/login", figma: { mobile: "x" } },
    ],
  };
  assert.deepEqual(mappingProblems(mapping), [
    "Orders: key must be lowercase letters, digits and hyphens",
    "login: route must start with /",
    "login: duplicate key",
    "login: title is empty",
    "login: figma.mobile is not a node ID",
  ]);
  const components: Mapping = {
    kind: "components",
    members: [{ key: "button", title: "Button", figma: { node: "12", set: "1:0", setName: "Button", variant: "A" }, story: { id: "button" } }],
  };
  assert.deepEqual(mappingProblems(components), ["button: figma.node is not a node ID", "button: story.id is not a Storybook story ID"]);
});

test("reads a mapping and names the Figma nodes of each member", () => {
  const root = mkdtempSync(path.join(tmpdir(), "mapping-"));
  writeFileSync(path.join(root, "screens.json"), JSON.stringify({ kind: "screens", members: [{ key: "login", title: "Login", route: "/login", figma: { desktop: "2:2", mobile: "2:3" } }] }));
  const mapping = readMapping(root, "screens.json");
  assert.equal(mapping.kind, "screens");
  if (mapping.kind !== "screens") return;
  assert.deepEqual(memberFigmaNodes(mapping, mapping.members[0] ?? assert.fail()), { desktop: "2:2", mobile: "2:3" });
  writeFileSync(path.join(root, "broken.json"), JSON.stringify({ kind: "screens", members: [{ key: "x", title: "X", route: "x", figma: {} }] }));
  assert.throws(() => readMapping(root, "broken.json"), /mapping broken.json is invalid/);
});

test("accepts a planned screen with an empty design reference", () => {
  assert.deepEqual(mappingProblems({ kind: "screens", members: [{ key: "planned", title: "Still to design", route: "/planned", figma: {}, ready: "main" }] }), []);
});
