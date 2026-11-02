// The adapter against the pinned Stele: its outputs validate against Stele's
// schemas, and Stele's own `ui discover` runs the adapter command with the
// fake relay standing in for Paper Desktop.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { capture, discover } from "../src/adapter.ts";
import { run, schemas, stele, steleProject } from "./stele-project.ts";
import {
  captureOf,
  componentMapping,
  componentNodes,
  desktop,
  FILE_ID,
  fixture,
  flowDigest,
  flowMapping,
  flowNodes,
  LOCATOR,
  mobile,
  relayEnvironment,
  scope,
  screenNodes,
} from "./fixtures.ts";

const skip = existsSync(schemas) ? false : "the pinned Stele is not installed; run pnpm stele:install";

function validator(name: string): (value: unknown) => string[] {
  const validate = new Ajv2020({ allErrors: true, strict: false }).compile(JSON.parse(readFileSync(path.join(schemas, name), "utf8")) as object);
  return (value) => (validate(value) ? [] : (validate.errors ?? []).map((error) => `${error.instancePath} ${error.message ?? ""}`));
}

// @verifies scn.uipaper.818c10df2d83.unit
test("writes inventories and results that match Stele's schemas", { skip }, async () => {
  const { root, options, paper } = fixture(componentMapping, componentNodes());
  const digest = paper.digest(["1-0", "2-0"]);
  const planned = scope("component-set", [{ key: "storybook", environment: {} }], digest);
  await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [planned] }, options);
  const inventory = JSON.parse(readFileSync(path.join(root, "artifacts/ui/inventories/scope.json"), "utf8"));
  assert.deepEqual(validator("inventory.schema.json")(inventory), []);
  const captures = await capture(
    {
      schemaVersion: 1,
      operation: "capture",
      revision: "r",
      outputDir: "artifacts/ui/captures/run",
      scopes: [planned],
      captures: [captureOf("button-primary", "storybook", digest), captureOf("switch-on", "storybook", digest)],
    },
    options,
  );
  assert.deepEqual(validator("result.schema.json")({ schemaVersion: 1, provider: "paper", providerVersion: "1.0.0", captures }), []);
});

// @verifies scn.uipaper.1b370c81baa6.integration
test("discovers a Paper scope through Stele's own ui discover", { skip }, async () => {
  const { paper } = fixture(componentMapping, componentNodes());
  const root = mkdtempSync(path.join(tmpdir(), "ui-paper-stele-"));
  const scopeId = steleProject(root, {
    kind: "component-set",
    locator: LOCATOR,
    digest: paper.digest(["1-0", "2-0"]),
    mapping: componentMapping,
    variants: [{ key: "storybook" }],
    allowedPrefix: `https://app.paper.design/file/${FILE_ID}`,
  });
  const result = await run(stele, ["ui", "discover", "--root", root, "--json"], relayEnvironment(root, paper.nodesById));
  assert.equal(result.code, 0, result.stdout + result.stderr);
  const outcomes = (JSON.parse(result.stdout) as { outcomes: { id: string; state: string }[] }).outcomes;
  assert.deepEqual(outcomes, [{ id: scopeId, state: "current" }]);
  const tools = readFileSync(path.join(root, "relay.log"), "utf8");
  assert.match(tools, /"name":"get_jsx"/);
});

// @verifies scn.papermcptools.d455ea4c26d9.integration
test("discovers a Paper scope through Stele's ui discover on the current Paper and on one that only has list_files", { skip }, async () => {
  for (const listing of ["current", "legacy"] as const) {
    const { paper } = fixture(componentMapping, componentNodes());
    const root = mkdtempSync(path.join(tmpdir(), "ui-paper-stele-"));
    const scopeId = steleProject(root, {
      kind: "component-set",
      locator: LOCATOR,
      digest: paper.digest(["1-0", "2-0"]),
      mapping: componentMapping,
      variants: [{ key: "storybook" }],
      allowedPrefix: `https://app.paper.design/file/${FILE_ID}`,
    });
    const result = await run(stele, ["ui", "discover", "--root", root, "--json"], relayEnvironment(root, paper.nodesById, { listing }));
    assert.equal(result.code, 0, result.stdout + result.stderr);
    const outcomes = (JSON.parse(result.stdout) as { outcomes: { id: string; state: string }[] }).outcomes;
    assert.deepEqual(outcomes, [{ id: scopeId, state: "current" }], listing);
    const asked = readFileSync(path.join(root, "relay.log"), "utf8")
      .trim()
      .split("\n")
      .map((line) => (JSON.parse(line) as { name?: string }).name)
      .filter((name) => name?.startsWith("list_") === true);
    assert.deepEqual(asked, listing === "current" ? ["list_resources"] : ["list_resources", "list_files"], listing);
  }
});

// @verifies scn.designflows.5d2598192344.unit.2
test("writes Paper flow inventories and results, recordings included, that match Stele's schemas", { skip }, async () => {
  const { root, options, paper } = fixture(flowMapping, flowNodes());
  const digest = flowDigest(paper);
  const planned = scope("flow", [desktop, mobile], digest);
  await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [planned] }, options);
  const inventory = JSON.parse(readFileSync(path.join(root, "artifacts/ui/inventories/scope.json"), "utf8"));
  assert.deepEqual(validator("inventory.schema.json")(inventory), []);
  const captures = await capture(
    {
      schemaVersion: 1,
      operation: "capture",
      revision: "r",
      outputDir: "artifacts/ui/captures/run",
      scopes: [planned],
      captures: [
        captureOf("cart", "desktop", digest, desktop.environment),
        captureOf("payment", "mobile", digest, mobile.environment),
        { ...captureOf("payment", "desktop", digest, desktop.environment), id: "ui.designsystem.0a1b2c3d4e5f.payment.desktop.recording", kind: "recording" as const },
      ],
    },
    options,
  );
  assert.deepEqual(
    captures.map((entry) => entry.status),
    ["matched", "unavailable", "matched"],
  );
  assert.equal(captures[2]?.recording?.durationMs, 987);
  assert.deepEqual(validator("result.schema.json")({ schemaVersion: 1, provider: "paper", providerVersion: "1.1.0", captures }), []);
});

interface ShownScope {
  id: string;
  designCoverage: {
    rows: { key: string; order?: number; cells: { variant: string; state: string; reason?: string; design?: { locator: string; selector?: string } }[] }[];
    recording?: { cells: { variant: string; state: string; checkpoints?: string[] }[] };
  };
}

async function discoverAndShow(root: string, env: NodeJS.ProcessEnv, scopeId: string): Promise<ShownScope> {
  const discovered = await run(stele, ["ui", "discover", "--root", root, "--json"], env);
  assert.equal(discovered.code, 0, discovered.stdout + discovered.stderr);
  assert.deepEqual((JSON.parse(discovered.stdout) as { outcomes: unknown[] }).outcomes, [{ id: scopeId, state: "current" }]);
  const shown = await run(stele, ["ui", "show", "--root", root, "--phase", "plan", "--json"], env);
  assert.equal(shown.code, 0, shown.stdout + shown.stderr);
  return (JSON.parse(shown.stdout) as { uiScopes: ShownScope[] }).uiScopes.find((candidate) => candidate.id === scopeId) ?? assert.fail("no scope in ui show");
}

const viewports = [
  { key: "desktop", viewport: { width: 1440, height: 1000 } },
  { key: "mobile", viewport: { width: 375, height: 812 } },
];

// @verifies scn.designflows.e299bce02f54.integration.2
test("discovers a Paper flow through Stele, which shows its checkpoints in reading order with the recording row", { skip }, async () => {
  const { paper } = fixture(flowMapping, flowNodes());
  const root = mkdtempSync(path.join(tmpdir(), "ui-paper-stele-"));
  const scopeId = steleProject(root, { kind: "flow", locator: LOCATOR, digest: flowDigest(paper), mapping: flowMapping, variants: viewports, allowedPrefix: `https://app.paper.design/file/${FILE_ID}` });
  const shown = await discoverAndShow(root, relayEnvironment(root, paper.nodesById), scopeId);
  assert.deepEqual(
    shown.designCoverage.rows.map((row) => [row.order, row.key, row.cells.map((cell) => cell.state)]),
    [
      [1, "cart", ["present", "present"]],
      [2, "payment", ["present", "missing-optional"]],
    ],
  );
  assert.deepEqual(shown.designCoverage.recording?.cells, [
    { variant: "desktop", state: "present", checkpoints: ["payment"] },
    { variant: "mobile", state: "not-applicable" },
  ]);
});

// @verifies scn.designcoveragedata.a9811e7a12c2.integration.2
test("shows Stele's coverage matrix of a present, a not-applicable, and a missing Paper design", { skip }, async () => {
  const mapping = { kind: "screens", members: [{ key: "login", title: "Login", route: "/login", paper: { desktop: "4-0" }, notApplicable: { mobile: "One card at every width." } }] };
  const nodes = { "4-0": screenNodes()["4-0"] ?? assert.fail() };
  const { paper } = fixture(mapping, nodes);
  const root = mkdtempSync(path.join(tmpdir(), "ui-paper-stele-"));
  const scopeId = steleProject(root, {
    kind: "surface-set",
    locator: LOCATOR,
    digest: paper.digest(["4-0"]),
    mapping,
    variants: [...viewports, { key: "tablet", viewport: { width: 800, height: 1000 } }],
    allowedPrefix: `https://app.paper.design/file/${FILE_ID}`,
  });
  const shown = await discoverAndShow(root, relayEnvironment(root, paper.nodesById), scopeId);
  const [row] = shown.designCoverage.rows;
  assert.deepEqual(
    row?.cells.map((cell) => [cell.variant, cell.state, cell.reason ?? cell.design?.selector]),
    [
      ["desktop", "present", "4-0"],
      ["mobile", "not-applicable", "One card at every width."],
      ["tablet", "missing-optional", undefined],
    ],
  );
  assert.equal(row?.cells[0]?.design?.locator, LOCATOR);
});

// @verifies scn.plannedscreens.3b0a79544564.integration
test("shows wholly undesigned planned screens through pinned Stele discovery", { skip }, async () => {
 const mapping = { kind: "screens", members: [{ key: "planned", title: "Still to design", route: "/planned", paper: {}, ready: "main" }] };
 const { paper } = fixture(mapping, {});
 const root = mkdtempSync(path.join(tmpdir(), "ui-paper-stele-"));
 const scopeId = steleProject(root, { kind: "surface-set", locator: LOCATOR, digest: paper.digest([]), mapping, variants: viewports, allowedPrefix: `https://app.paper.design/file/${FILE_ID}` });
 const shown = await discoverAndShow(root, relayEnvironment(root, paper.nodesById), scopeId);
 assert.deepEqual(shown.designCoverage.rows.map((row) => [row.key, row.cells.map((cell) => cell.state)]), [["planned", ["missing-optional", "missing-optional"]]]);
});
