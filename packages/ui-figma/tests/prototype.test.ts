// A Figma prototype as a flow source: the path its connections take from a
// starting point, with back links ignored and branches chosen explicitly.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { discover } from "../src/adapter.ts";
import { destinations } from "../src/flow.ts";
import { containerNode, desktop, designFixture, flowScope, frameNode, linkTo } from "./fixtures.ts";

function button(id: string, ...links: ReturnType<typeof linkTo>[]) {
  return { id, name: "Button", type: "INSTANCE", interactions: links };
}

function page(frames: ReturnType<typeof frameNode>[]) {
  return containerNode("0:1", "CANVAS", frames, { flowStartingPoints: [{ nodeId: "50:1", name: "Checkout" }] });
}

function mapping(via?: Record<string, string>) {
  return { kind: "flow", sources: { desktop: { prototype: { page: "0:1", start: "Checkout", ...(via === undefined ? {} : { via }) } } }, checkpoints: [] };
}

async function checkpoints(documents: ReturnType<typeof containerNode>[], flow: object): Promise<string[]> {
  const { root, options } = designFixture(flow, documents);
  await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [flowScope([desktop])] }, options);
  const inventory = JSON.parse(readFileSync(path.join(root, "artifacts/ui/inventories/scope.json"), "utf8"));
  return inventory.members.map((member: { key: string }) => member.key);
}

// @verifies scn.designflows.69844502340a.unit
test("follows a linear prototype from its starting point, ignoring the link back", async () => {
  const documents = [
    page([
      frameNode("50:3", "Receipt", 0, 600, { children: [button("50:31", linkTo("50:1"))] }),
      frameNode("50:1", "Cart", 400, 0, { children: [button("50:11", linkTo("50:2"))] }),
      frameNode("50:2", "Payment", 0, 0, { children: [button("50:21", linkTo("50:3")), button("50:22", linkTo("50:1"))] }),
      frameNode("50:9", "Unlinked", 800, 0),
    ]),
  ];
  assert.deepEqual(await checkpoints(documents, mapping()), ["cart", "payment", "receipt"]);
  assert.deepEqual(destinations(frameNode("1:1", "X", 0, 0, { children: [button("1:2", linkTo("2:2", "SWAP"), linkTo("3:3", "OVERLAY"))] })), ["3:3"]);
});

// @verifies scn.designflows.7fd006b7cbd1.unit
test("refuses a branching prototype until via chooses the branch", async () => {
  const documents = [
    page([
      frameNode("50:1", "Cart", 0, 0, { children: [button("50:11", linkTo("50:2")), button("50:12", linkTo("50:4"))] }),
      frameNode("50:2", "Payment", 400, 0, { children: [button("50:21", linkTo("50:3"))] }),
      frameNode("50:3", "Receipt", 800, 0),
      frameNode("50:4", "Gift card", 400, 600),
    ]),
  ];
  await assert.rejects(checkpoints(documents, mapping()), /prototype frame "Cart" \(50:1\) branches to "Payment" \(50:2\) and "Gift card" \(50:4\); choose one with via/);
  assert.deepEqual(await checkpoints(documents, mapping({ "50:1": "50:2" })), ["cart", "payment", "receipt"]);
  assert.deepEqual(await checkpoints(documents, mapping({ "50-1": "50-4" })), ["cart", "gift-card"]);
});
