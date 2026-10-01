import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { capture, discover, figmaDesignDigest } from "../src/adapter.ts";
import {
  captureOf,
  componentMapping,
  containerNode,
  designFixture,
  desktop,
  fakeFigmaApi,
  fixture,
  flowScope,
  frameNode,
  LOCATOR,
  mobile,
  scope,
  solid,
  steleProject,
  storybookIndex,
} from "./fixtures.ts";

const repository = path.resolve(import.meta.dirname, "..", "..", "..");
// Core's package under the name stele-artifact.json pins.
const steleSpec = (JSON.parse(readFileSync(path.join(repository, "stele-artifact.json"), "utf8")) as { package: string }).package;
const stele = path.join(repository, ".stele", "node_modules", ".bin", "stele");
const schemas = path.join(repository, ".stele", "node_modules", steleSpec, "fixtures", "ui-adapter", "v1");
const cli = path.resolve(import.meta.dirname, "..", "src", "cli.ts");
const skip = existsSync(schemas) ? false : "the pinned Stele is not installed; run pnpm stele:install";

function validator(name: string): (value: unknown) => string[] {
  const validate = new Ajv2020({ allErrors: true, strict: false }).compile(JSON.parse(readFileSync(path.join(schemas, name), "utf8")) as object);
  return (value) => (validate(value) ? [] : (validate.errors ?? []).map((error) => `${error.instancePath} ${error.message ?? ""}`));
}

// @verifies scn.uifigma.5ab72291ea73.unit
test("writes inventories and results that match Stele's schemas", { skip }, async () => {
  const { root, options } = fixture(componentMapping, { "1:1": solid(20, 10, [254, 206, 31]), "1:2": solid(46, 36, [27, 153, 139]) });
  await discover({ schemaVersion: 1, operation: "discover", revision: "r", scopes: [scope("component-set", [{ key: "storybook", environment: {} }])] }, options);
  const inventory = JSON.parse(readFileSync(path.join(root, "artifacts/ui/inventories/scope.json"), "utf8"));
  assert.deepEqual(validator("inventory.schema.json")(inventory), []);
  const captures = await capture(
    {
      schemaVersion: 1,
      operation: "capture",
      revision: "r",
      outputDir: "artifacts/ui/captures/run",
      scopes: [scope("component-set", [{ key: "storybook", environment: {} }])],
      captures: [captureOf("button-primary-md", "storybook"), captureOf("switch-on", "storybook")],
    },
    options,
  );
  assert.deepEqual(validator("result.schema.json")({ schemaVersion: 1, provider: "figma", providerVersion: "1.0.0", captures }), []);
});

function run(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

// @verifies scn.uifigma.dddf965f3445.integration
test("discovers a Figma scope through Stele's own ui discover", { skip }, async () => {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (request.headers["x-figma-token"] !== "fixture-token" || !url.pathname.endsWith("/nodes")) {
      response.writeHead(404).end();
      return;
    }
    const nodes = Object.fromEntries(
      (url.searchParams.get("ids") ?? "").split(",").map((id) => [id, { document: { id, name: `Variant ${id}`, type: "COMPONENT", absoluteBoundingBox: { x: 5, y: 5, width: 20, height: 10 } } }]),
    );
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ nodes }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = (server.address() as AddressInfo).port;
    const root = mkdtempSync(path.join(tmpdir(), "ui-figma-stele-"));
    const scopeId = "ui.design.0a1b2c3d4e5f";
    const files: Record<string, string> = {
      "stele.config.json": JSON.stringify({
        schemaVersion: 1,
        adapter: "openspec",
        change: "design",
        ui: { providers: { figma: { allowedPrefixes: ["https://www.figma.com/design/k5vPlsiL0SB46JiL4mNBPz/"] } }, adapter: { command: ["node", cli] } },
      }),
      "openspec/changes/design/specs/design/spec.md":
        "## ADDED Requirements\n\n### Requirement: Show the design system\nVerification-ID: req.design.000000000000\n\nThe app SHALL show its components as designed.\n\n" +
        "#### Scenario: Show a button\nVerification-ID: scn.design.000000000001\n\n- **WHEN** a button is shown\n- **THEN** it looks as designed\n",
      "openspec/changes/design/ui-verification-plan.json": JSON.stringify({
        schemaVersion: 1,
        changeId: "design",
        scopes: [
          {
            id: scopeId,
            kind: "component-set",
            links: { scenarios: ["scn.design.000000000001"] },
            design: { provider: "figma", locator: LOCATOR, digest: figmaDesignDigest(LOCATOR) },
            entrypoint: { kind: "storybook", ref: "mappings/map.json" },
            variants: [{ key: "storybook" }],
          },
        ],
      }),
      "mappings/map.json": JSON.stringify(componentMapping),
    };
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), content);
    }
    const result = await run(stele, ["ui", "discover", "--root", root, "--json"], {
      ...process.env,
      FIGMA_TOKEN: "fixture-token",
      FIGMA_API_URL: `http://127.0.0.1:${String(port)}/v1`,
    });
    assert.equal(result.code, 0, result.stdout + result.stderr);
    const outcomes = (JSON.parse(result.stdout) as { outcomes: { id: string; state: string }[] }).outcomes;
    assert.deepEqual(outcomes, [{ id: scopeId, state: "current" }]);
  } finally {
    server.close();
  }
});

const flowMapping = {
  kind: "flow",
  user: "resident@example.com",
  sources: { desktop: { section: "10:0" }, mobile: { section: "20:0" } },
  record: ["desktop"],
  checkpoints: [
    { key: "cart", frame: "Cart", route: "/cart" },
    { key: "payment", frame: "Payment", route: "/pay" },
  ],
};
const flowBoards = () => [
  containerNode("10:0", "SECTION", [frameNode("10:2", "Payment", 150, 0), frameNode("10:1", "Cart", 0, 0)]),
  containerNode("20:0", "SECTION", [frameNode("20:1", "Cart", 0, 0)]),
];

// @verifies scn.designflows.5d2598192344.unit
test("writes flow inventories and results, recordings included, that match Stele's schemas", { skip }, async () => {
  const { root, options } = designFixture(flowMapping, flowBoards(), { "10:1": solid(40, 30, [245, 246, 247]), "10:2": solid(40, 30, [0, 0, 0]) });
  const planned = flowScope([desktop, mobile]);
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
        captureOf("cart", "desktop", desktop.environment),
        captureOf("payment", "desktop", desktop.environment),
        captureOf("payment", "mobile", mobile.environment),
        { ...captureOf("payment", "desktop", desktop.environment), id: "ui.designsystem.0a1b2c3d4e5f.payment.desktop.recording", kind: "recording" as const },
      ],
    },
    options,
  );
  assert.deepEqual(
    captures.map((entry) => entry.status),
    ["matched", "mismatched", "unavailable", "matched"],
  );
  assert.deepEqual(validator("result.schema.json")({ schemaVersion: 1, provider: "figma", providerVersion: "1.1.0", captures }), []);
});

async function discoverAndShow(kind: "flow" | "component-set" | "surface-set", mapping: object, variants: object[], documents: Parameters<typeof fakeFigmaApi>[0], files: Record<string, string> = {}, extraEnv: NodeJS.ProcessEnv = {}) {
  const api = await fakeFigmaApi(documents);
  try {
    const root = mkdtempSync(path.join(tmpdir(), "ui-figma-stele-"));
    const scopeId = steleProject(root, cli, { kind, mapping, variants, files });
    const env = { ...process.env, FIGMA_TOKEN: "fixture-token", FIGMA_API_URL: api.url, ...extraEnv };
    const discovered = await run(stele, ["ui", "discover", "--root", root, "--json"], env);
    assert.equal(discovered.code, 0, discovered.stdout + discovered.stderr);
    assert.deepEqual((JSON.parse(discovered.stdout) as { outcomes: unknown[] }).outcomes, [{ id: scopeId, state: "current" }]);
    const shown = await run(stele, ["ui", "show", "--root", root, "--phase", "plan", "--json"], env);
    assert.equal(shown.code, 0, shown.stdout + shown.stderr);
    const view = JSON.parse(shown.stdout) as { uiScopes: { id: string; members: { key: string }[]; designCoverage: DesignCoverage }[] };
    return view.uiScopes.find((candidate) => candidate.id === scopeId) ?? assert.fail("no scope in ui show");
  } finally {
    api.close();
  }
}

interface DesignCoverage {
  rows: { key: string; order?: number; cells: { variant: string; state: string; reason?: string; design?: { locator: string; selector?: string } }[] }[];
  recording?: { cells: { variant: string; state: string; checkpoints?: string[] }[] };
}

const viewports = [
  { key: "desktop", viewport: { width: 1440, height: 1000 } },
  { key: "mobile", viewport: { width: 375, height: 812 } },
];

// @verifies scn.designflows.e299bce02f54.integration
test("discovers a flow through Stele, which shows its checkpoints in the design's order with the recording row", { skip }, async () => {
  const shown = await discoverAndShow("flow", flowMapping, viewports, flowBoards());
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

// @verifies scn.designcoveragedata.a9811e7a12c2.integration
test("shows Stele's coverage matrix of a present, a not-applicable, and a missing design", { skip }, async () => {
  const mapping = { kind: "screens", members: [{ key: "login", title: "Login", route: "/login", figma: { desktop: "2:2" }, notApplicable: { mobile: "One card at every width." } }] };
  const shown = await discoverAndShow("surface-set", mapping, [...viewports, { key: "tablet", viewport: { width: 800, height: 1000 } }], [frameNode("2:2", "Login", 0, 0)]);
  const [row] = shown.designCoverage.rows;
  assert.deepEqual(
    row?.cells.map((cell) => [cell.variant, cell.state, cell.reason ?? cell.design?.selector]),
    [
      ["desktop", "present", "2:2"],
      ["mobile", "not-applicable", "One card at every width."],
      ["tablet", "missing-optional", undefined],
    ],
  );
  assert.equal(row?.cells[0]?.design?.locator, `${LOCATOR}&node-id=2-2`);
});

// @verifies scn.storybookinventory.5ca7b8bccbc2.integration
test("discovers a Storybook component set through Stele from a served index and a parameters file", { skip }, async () => {
  const index = JSON.stringify(storybookIndex(["atoms-badge--default", "atoms-button--default"]));
  const storybook = createServer((request, response) => {
    if (request.url === "/index.json") response.writeHead(200, { "content-type": "application/json" }).end(index);
    else response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => storybook.listen(0, "127.0.0.1", resolve));
  try {
    const parameters = { v: 3, stories: { "atoms-badge--default": { parameters: { design: { type: "figma", url: "https://www.figma.com/design/k5vPlsiL0SB46JiL4mNBPz/Design-system?node-id=10-1" } } } } };
    const shown = await discoverAndShow(
      "component-set",
      { kind: "storybook", index: { url: true }, parameters: { file: "stories.json" } },
      [{ key: "storybook" }],
      [frameNode("10:1", "Badge", 0, 0)],
      { "stories.json": JSON.stringify(parameters) },
      { STELE_UI_STORYBOOK_URL: `http://127.0.0.1:${String((storybook.address() as AddressInfo).port)}` },
    );
    assert.deepEqual(
      shown.designCoverage.rows.map((row) => [row.key, row.cells.map((cell) => [cell.state, cell.design?.selector])]),
      [
        ["atoms-badge--default", [["present", "10:1"]]],
        ["atoms-button--default", [["missing-optional", undefined]]],
      ],
    );
  } finally {
    storybook.close();
  }
});
