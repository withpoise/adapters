// Flow scopes with Paper: checkpoints from a page's artboards in reading
// order, read through Paper's read tools, and captured per checkpoint.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { capture, discover } from "../src/adapter.ts";
import { StdioRelayEndpoint } from "../src/endpoint.ts";
import { PaperClient, READ_TOOLS } from "../src/paper.ts";
import {
  artboard,
  captureOf,
  desktop,
  fixture,
  flowDigest,
  flowMapping,
  flowNodes,
  mobile,
  placed,
  RELAY,
  relayEnvironment,
  scope,
  screenMapping,
  screenNodes,
  shot,
} from "./fixtures.ts";

// @verifies scn.designflows.4999dadf2893.unit.2
test("refuses a Paper mapping that does not fit its scope, and a prototype source", async () => {
  const flow = fixture(flowMapping, flowNodes());
  await assert.rejects(
    discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("surface-set", [desktop], "sha256:x")] }, flow.options),
    /is a surface-set, but its mapping is a flow mapping, which maps a flow/,
  );
  const screens = fixture(screenMapping, screenNodes());
  await assert.rejects(
    discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("flow", [desktop], "sha256:x")] }, screens.options),
    /is a flow, but its mapping is a screens mapping, which maps a surface-set/,
  );
  const tablet = fixture({ ...flowMapping, sources: { ...flowMapping.sources, tablet: { page: "p-3" } } }, flowNodes());
  await assert.rejects(
    discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("flow", [desktop, mobile], "sha256:x")] }, tablet.options),
    /sources names variant tablet, which the scope does not plan/,
  );
  const prototype = fixture({ ...flowMapping, sources: { desktop: { prototype: { page: "p-1", start: "Cart" } } } }, flowNodes());
  await assert.rejects(
    discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("flow", [desktop], "sha256:x")] }, prototype.options),
    /a Paper flow source is a page \({"page": "<page id>"}\), not prototype; Paper has no prototype links/,
  );
});

// @verifies scn.designflows.30bcc8ceb1be.unit
test("takes a Paper page's visible artboards in reading order, through Paper's read tools only", async () => {
  const nodes = {
    "3-0": placed("Receipt", "p-1", 0, 400),
    "2-0": placed("Payment", "p-1", 300, 2),
    "1-0": placed("Cart", "p-1", 0, 0),
    "9-0": placed("Old cart", "p-1", 600, 0, { hidden: true }),
  };
  const mapping = { kind: "flow", sources: { desktop: { page: "p-1" } }, checkpoints: [] };
  const { root, options, paper } = fixture(mapping, nodes);
  const client = new PaperClient(await StdioRelayEndpoint.start(RELAY, relayEnvironment(root, paper.nodesById)));
  try {
    const digest = paper.digest(["1-0", "2-0", "3-0"], { desktop: ["1-0", "2-0", "3-0"] });
    await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("flow", [desktop], digest)] }, { ...options, paper: client });
    const inventory = JSON.parse(readFileSync(path.join(root, "artifacts/ui/inventories/scope.json"), "utf8"));
    assert.deepEqual(
      inventory.members.map((member: { order: number; key: string; designs: { desktop: { selector: string } } }) => [member.order, member.key, member.designs.desktop.selector]),
      [
        [1, "cart", "1-0"],
        [2, "payment", "2-0"],
        [3, "receipt", "3-0"],
      ],
    );
    assert.equal(inventory.revision, digest);
  } finally {
    await client.close();
  }
  const tools = readFileSync(path.join(root, "relay.log"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { method: string; name?: string; arguments?: { nodeIds?: string[] } })
    .filter((entry) => entry.method === "tools/call");
  assert.ok(tools.every((entry) => READ_TOOLS.has(entry.name ?? "")));
  assert.ok(tools.some((entry) => entry.name === "get_node_info" && entry.arguments?.nodeIds?.[0] === "root_node_p-1"));
});

// @verifies scn.designflows.17e0873cfff0.unit.2
test("judges each Paper checkpoint against its artboard, as the flow's user at its variant's viewport", async () => {
  const nodes = flowNodes();
  nodes["20-0"] = { ...placed("Payment", "p-1", 500, 4), ...artboard(40, 30, "#000000", shot(40, 30, [0, 0, 0]), "Payment") };
  const { options, calls, paper } = fixture(flowMapping, nodes);
  const digest = paper.digest(["10-0", "20-0", "40-0"], { desktop: ["10-0", "20-0"], mobile: ["40-0"] });
  const planned = scope("flow", [desktop, mobile], digest);
  const entries = await capture(
    {
      schemaVersion: 1,
      operation: "capture",
      revision: "r",
      outputDir: "artifacts/ui/captures/run",
      scopes: [planned],
      captures: [
        captureOf("cart", "desktop", digest, desktop.environment),
        captureOf("cart", "mobile", digest, mobile.environment),
        captureOf("payment", "desktop", digest, desktop.environment),
        captureOf("payment", "mobile", digest, mobile.environment),
      ],
    },
    options,
  );
  assert.deepEqual(
    entries.map((entry) => [entry.member, entry.status, entry.reason?.startsWith("no paper") === true ? entry.reason : ""]),
    [
      ["cart", "matched", ""],
      ["cart", "matched", ""],
      ["payment", "mismatched", ""],
      ["payment", "unavailable", "no paper design for variant mobile"],
    ],
  );
  assert.equal(flowDigest(paper), digest);
  const screens = calls.filter((call) => "screen" in (call as object)).map((call) => (call as { screen: { route: string; viewport: object; user?: string } }).screen);
  assert.deepEqual(
    screens.map(({ route, viewport, user }) => ({ route, viewport, user })),
    [
      { route: "/cart", viewport: desktop.environment.viewport, user: "shopper@example.com" },
      { route: "/cart", viewport: mobile.environment.viewport, user: "shopper@example.com" },
      { route: "/pay", viewport: desktop.environment.viewport, user: "shopper@example.com" },
    ],
  );
});
