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
import { captureOf, componentMapping, componentNodes, FILE_ID, fixture, LOCATOR, relayEnvironment, scope } from "./fixtures.ts";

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
