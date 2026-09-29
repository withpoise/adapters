import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { findRunnerConfig, parseRunnerConfig } from "../src/index.ts";

const group = { id: "admin", files: ["apps/admin/**/*.spec.ts"] };

test("reads a configuration with its defaults", () => {
  const config = parseRunnerConfig({ groups: [group] }, "/repo/e2e");
  assert.deepEqual(config, {
    directory: "/repo/e2e",
    artifacts: "artifacts/e2e",
    retainVariable: "STELE_RUNNER_RETAIN",
    groups: [{ id: "admin", files: ["apps/admin/**/*.spec.ts"], cwd: ".", env: {}, environment: {}, timeoutSeconds: 1800, tool: {} }],
    tool: { playwright: ["npx", "playwright", "test"] },
  });
});

// @verifies scn.runnerplaywright.6f62f189365c.unit
test("rejects a configuration it cannot run exactly", () => {
  for (const [value, message] of [
    [[], /must be an object/],
    [{ groups: [] }, /at least one group/],
    [{ groups: [group], cache: true }, /cache is not a field/],
    [{ groups: [group], retainVariable: "retain" }, /environment variable name/],
    [{ groups: [group], playwright: [] }, /playwright must be a non-empty list/],
    [{ groups: [group], artifacts: "/tmp" }, /artifacts must be a path relative/],
    [{ groups: [1] }, /groups\[0\] must be an object/],
    [{ groups: [{ ...group, id: "Admin" }] }, /id must be a new lowercase group id/],
    [{ groups: [group, group] }, /groups\[1\].id must be a new/],
    [{ groups: [{ ...group, files: [] }] }, /files must list at least one glob/],
    [{ groups: [{ ...group, env: { A: 1 } }] }, /env must map names to strings/],
    [{ groups: [{ ...group, environment: [] }] }, /environment must be an object/],
    [{ groups: [{ ...group, environment: { start: ["x"] } }] }, /start is not a field/],
    [{ groups: [{ ...group, environment: { wrap: ["a"], setup: ["b"] } }] }, /either wrap or setup and teardown/],
    [{ groups: [{ ...group, timeoutSeconds: 0 }] }, /timeoutSeconds must be a positive integer/],
    [{ groups: [{ ...group, retries: 1 }] }, /retries is not a field/],
  ] as const) {
    assert.throws(() => parseRunnerConfig(value, "/repo"), message);
  }
});

test("finds the configuration from the batch's folder upwards", () => {
  const file = path.join("/repo", "e2e", "stele-runner-playwright.json");
  assert.equal(findRunnerConfig("/repo/e2e/apps/admin", (candidate) => candidate === file), file);
  assert.throws(() => findRunnerConfig("/repo", () => false), /pass --config/);
});
