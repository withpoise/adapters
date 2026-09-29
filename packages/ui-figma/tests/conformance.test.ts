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
import { captureOf, componentMapping, fixture, LOCATOR, scope, solid } from "./fixtures.ts";

const repository = path.resolve(import.meta.dirname, "..", "..", "..");
const stele = path.join(repository, ".stele", "node_modules", ".bin", "stele");
const schemas = path.join(repository, ".stele", "node_modules", "stele-spec", "fixtures", "ui-adapter", "v1");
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
