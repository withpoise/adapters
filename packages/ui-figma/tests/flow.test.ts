// Flow scopes with Figma: checkpoints ordered by the design, keyed and aligned
// across variants, captured per checkpoint, and recorded as one journey.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { capture, discover } from "../src/adapter.ts";
import { captureOf, containerNode, desktop, designFixture, flowScope, frameNode, mobile, scope, screenMapping, solid } from "./fixtures.ts";

const flowMapping = {
  kind: "flow",
  user: "resident@example.com",
  sources: { desktop: { section: "10:0" }, mobile: { section: "20:0" } },
  record: ["desktop"],
  checkpoints: [
    { key: "cart", frame: "Cart", route: "/cart", ready: "main" },
    { key: "payment", frame: "Payment", route: "/pay", click: "Continue" },
    { key: "receipt", frame: "Receipt", route: "/receipt" },
  ],
};

function boards(moved = 0) {
  return [
    containerNode("10:0", "SECTION", [
      frameNode("10:3", "Receipt", 250 + moved, -2),
      frameNode("10:1", "Cart", 0, 0),
      frameNode("10:2", "Payment", 125, 4),
      frameNode("10:9", "Old cart", 400, 0, { visible: false }),
    ]),
    containerNode("20:0", "SECTION", [frameNode("20:1", "Cart", 0, 0), frameNode("20:2", "Payment", 0, 300)]),
  ];
}

function inventoryOf(root: string) {
  return JSON.parse(readFileSync(path.join(root, "artifacts/ui/inventories/scope.json"), "utf8"));
}

// @verifies scn.designflows.4999dadf2893.unit
test("refuses a mapping that does not fit its scope", async () => {
  const flowAsScreens = designFixture(flowMapping, boards());
  await assert.rejects(
    discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("surface-set", [desktop])] }, flowAsScreens.options),
    /is a surface-set, but its mapping is a flow mapping, which maps a flow/,
  );
  const screensAsFlow = designFixture(screenMapping, boards());
  await assert.rejects(
    discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [flowScope([desktop])] }, screensAsFlow.options),
    /is a flow, but its mapping is a screens mapping, which maps a surface-set/,
  );
  const unplanned = designFixture({ ...flowMapping, sources: { ...flowMapping.sources, tablet: { section: "10:0" } } }, boards());
  await assert.rejects(
    discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [flowScope([desktop, mobile])] }, unplanned.options),
    /sources names variant tablet, which the scope does not plan/,
  );
  const artboards = designFixture({ ...flowMapping, sources: { desktop: { artboards: "p-1" } } }, boards());
  await assert.rejects(
    discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [flowScope([desktop])] }, artboards.options),
    /a Figma flow source is a section, a page, or a prototype, not artboards/,
  );
});

// @verifies scn.designflows.28f7ba101b5b.unit
test("reads a section's visible frames row by row, and ignores a move that keeps the order", async () => {
  const twoRows = [
    containerNode("30:0", "SECTION", [
      frameNode("30:5", "Receipt", 130, 305),
      frameNode("30:2", "Address", 125, 3),
      frameNode("30:1", "Cart", 0, 0),
      frameNode("30:4", "Review", 0, 301),
      frameNode("30:3", "Payment", 250, -3),
      frameNode("30:6", "Draft", 500, 0, { visible: false }),
    ]),
  ];
  const mapping = { kind: "flow", sources: { desktop: { section: "30:0" } }, checkpoints: [] };
  const { root, options } = designFixture(mapping, twoRows);
  await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [flowScope([desktop])] }, options);
  const first = inventoryOf(root);
  assert.deepEqual(
    first.members.map((member: { key: string; order: number }) => [member.order, member.key]),
    [
      [1, "cart"],
      [2, "address"],
      [3, "payment"],
      [4, "review"],
      [5, "receipt"],
    ],
  );
  const moved = designFixture(mapping, [
    containerNode("30:0", "SECTION", [
      frameNode("30:5", "Receipt", 180, 320),
      frameNode("30:2", "Address", 125, 3),
      frameNode("30:1", "Cart", 0, 0),
      frameNode("30:4", "Review", 0, 301),
      frameNode("30:3", "Payment", 250, -3),
    ]),
  ]);
  await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [flowScope([desktop])] }, moved.options);
  assert.deepEqual(inventoryOf(moved.root), first);
});

// @verifies scn.designflows.e6bbb902cdea.unit
test("discovers a frame no mapping entry implements, and reports its captures as errors naming the missing route", async () => {
  const documents = [containerNode("40:0", "SECTION", [frameNode("40:1", "Cart", 0, 0), frameNode("40:2", "Gift Card", 125, 0), frameNode("40:3", "Payment", 250, 0)])];
  const mapping = { ...flowMapping, sources: { desktop: { section: "40:0" } }, record: [] };
  const { root, options } = designFixture(mapping, documents, { "40:2": solid(40, 30, [245, 246, 247]) });
  await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [flowScope([desktop])] }, options);
  const inventory = inventoryOf(root);
  assert.deepEqual(
    inventory.members.map((member: { key: string; title: string; order: number }) => [member.order, member.key, member.title]),
    [
      [1, "cart", "Cart"],
      [2, "gift-card", "Gift Card"],
      [3, "payment", "Payment"],
    ],
  );
  const [entry] = await capture(
    { schemaVersion: 1, operation: "capture", revision: "r", outputDir: "out", scopes: [flowScope([desktop])], captures: [captureOf("gift-card", "desktop", desktop.environment)] },
    options,
  );
  assert.equal(entry?.status, "error");
  assert.match(entry?.reason ?? "", /checkpoint gift-card has no route/);
});

// @verifies scn.designflows.17e0873cfff0.unit
test("judges each checkpoint against its frame, opened as the flow's user at its variant's viewport", async () => {
  const { options, calls } = designFixture(flowMapping, boards(), {
    "10:1": solid(40, 30, [245, 246, 247]),
    "20:2": solid(40, 30, [245, 246, 247]),
    "10:2": solid(40, 30, [0, 0, 0]),
  });
  const entries = await capture(
    {
      schemaVersion: 1,
      operation: "capture",
      revision: "r",
      outputDir: "artifacts/ui/captures/run",
      scopes: [flowScope([desktop, mobile])],
      captures: [captureOf("cart", "desktop", desktop.environment), captureOf("payment", "mobile", mobile.environment), captureOf("payment", "desktop", desktop.environment)],
    },
    options,
  );
  assert.deepEqual(
    entries.map((entry) => [entry.member, entry.status]),
    [
      ["cart", "matched"],
      ["payment", "matched"],
      ["payment", "mismatched"],
    ],
  );
  assert.ok(entries[2]?.diff !== undefined);
  const screens = calls.filter((call) => "screen" in (call as object)).map((call) => (call as { screen: { route: string; viewport: object; user?: string; click?: string } }).screen);
  assert.deepEqual(
    screens.map(({ route, viewport, user, click }) => ({ route, viewport, user, click })),
    [
      { route: "/cart", viewport: desktop.environment.viewport, user: "resident@example.com", click: undefined },
      { route: "/pay", viewport: mobile.environment.viewport, user: "resident@example.com", click: "Continue" },
      { route: "/pay", viewport: desktop.environment.viewport, user: "resident@example.com", click: "Continue" },
    ],
  );
});

// @verifies scn.designflows.99d23eb8b34e.unit
test("records the journey on the last checkpoint of each recorded variant, visiting the checkpoints in order", async () => {
  const { root, options, calls } = designFixture(flowMapping, boards());
  await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [flowScope([desktop, mobile])] }, options);
  const inventory = inventoryOf(root);
  assert.deepEqual(
    inventory.members.map((member: { key: string; variants: object }) => [member.key, member.variants]),
    [
      ["cart", { desktop: ["render"], mobile: ["render"] }],
      ["payment", { desktop: ["render"], mobile: ["render"] }],
      ["receipt", { desktop: ["render", "recording"], mobile: ["render"] }],
    ],
  );
  assert.equal(inventory.members[2].designs.mobile, undefined);
  const [entry] = await capture(
    {
      schemaVersion: 1,
      operation: "capture",
      revision: "r",
      outputDir: "artifacts/ui/captures/run",
      scopes: [flowScope([desktop, mobile])],
      captures: [{ ...captureOf("receipt", "desktop", desktop.environment), id: "ui.designsystem.0a1b2c3d4e5f.receipt.desktop.recording", kind: "recording" as const }],
    },
    options,
  );
  assert.equal(entry?.status, "matched", entry?.reason);
  assert.equal(entry?.recording?.mediaType, "video/webm");
  assert.equal(entry?.recording?.durationMs, 1234);
  const journeys = calls.filter((call) => "journey" in (call as object)).map((call) => (call as { journey: { user?: string; viewport: object; steps: { key: string; route: string }[] } }).journey);
  assert.equal(journeys.length, 1);
  assert.deepEqual(
    journeys[0]?.steps.map((step) => step.route),
    ["/cart", "/pay", "/receipt"],
  );
  assert.equal(journeys[0]?.user, "resident@example.com");
  assert.deepEqual(journeys[0]?.viewport, desktop.environment.viewport);
});
