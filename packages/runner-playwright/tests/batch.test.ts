import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { parseRunnerConfig, playwrightArguments, runBatch, selectGroup } from "../src/index.ts";
import { fakeRunner, project, quoteMeta } from "./helpers.ts";

const files = {
  "apps/admin/journeys/sign-in.spec.ts": "",
  "apps/admin/journeys/profile.spec.ts": "",
  "apps/shop/journeys/pay.spec.ts": "",
};

function config(root: string, environment: object = {}, extra: object = {}) {
  return parseRunnerConfig(
    {
      artifacts: "artifacts/e2e",
      playwright: ["pnpm", "exec", "playwright", "test"],
      groups: [
        { id: "admin", files: ["apps/admin/**/*.spec.ts"], playwrightConfig: "apps/admin/playwright.config.ts", env: { E2E_GROUP: "{group}" }, environment },
        { id: "shop", files: ["apps/shop/**/*.spec.ts"] },
      ],
      ...extra,
    },
    root,
  );
}

function stele(root: string, file: string, grep = "(?:^| )(?:signs in)(?: |$)"): string[] {
  return [`^(?:${quoteMeta(path.join(root, file))})$`, "--grep", grep, "--reporter=json"];
}

// The report Playwright writes: the fake writes it where the runner points Playwright.
function writesReport(invocation: { env?: NodeJS.ProcessEnv }): void {
  const report = invocation.env?.["PLAYWRIGHT_JSON_OUTPUT_FILE"];
  if (report !== undefined) {
    writeFileSync(report, '{"suites":[]}');
  }
}

// @verifies scn.runnerplaywright.84313fa73033.unit
test("maps Stele's file pattern to the group that owns the file", () => {
  const root = project(files);
  const selection = selectGroup(config(root), `^(?:${quoteMeta(path.join(root, "apps/admin/journeys/profile.spec.ts"))})$`);
  assert.equal(selection.group.id, "admin");
  assert.throws(() => selectGroup(config(root), `^${quoteMeta(path.join(root, "other.spec.ts"))}$`), /No test file/);
  assert.throws(() => selectGroup(config(root), "\\.spec\\.ts$"), /several groups: admin, shop/);
});

test("runs exactly the file and titles with the JSON reporter and outputs in the run folder", () => {
  const root = project(files);
  const selection = selectGroup(config(root), `^${quoteMeta(path.join(root, "apps/admin/journeys/sign-in.spec.ts"))}$`);
  assert.deepEqual(playwrightArguments(config(root), selection, { filePattern: "x", grep: "g" }, "/runs/1"), [
    "pnpm", "exec", "playwright", "test",
    "--config", path.join(root, "apps/admin/playwright.config.ts"),
    path.join(root, "apps/admin/journeys/sign-in.spec.ts"),
    "--grep", "g", "--reporter=json", "--output", "/runs/1/test-results",
  ]);
});

// @verifies scn.runnerplaywright.28d98f2cded1.unit
test("runs a group inside its wrapping environment and hands Stele the report", async () => {
  const root = project(files);
  const steleReport = path.join(root, "stele", "report.json");
  const { runner, calls } = fakeRunner((invocation) => {
    writesReport(invocation);
    return { exitCode: 1 };
  });
  const result = await runBatch({
    argv: stele(root, "apps/admin/journeys/sign-in.spec.ts"),
    config: config(root, { wrap: ["pnpm", "stack:test", "--run-id", "{runId}", "--retention", "{retention}", "--"] }),
    environment: { PLAYWRIGHT_JSON_OUTPUT_FILE: steleReport },
    processRunner: runner,
    now: new Date("2026-09-29T12:00:00Z"),
    suffix: "abc",
    log: () => {},
  });
  const runId = "stele-admin-20260929t120000-abc";
  assert.equal(result.exitCode, 1);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0]?.args.slice(0, 6), ["stack:test", "--run-id", runId, "--retention", "cleanup", "--"]);
  assert.equal(calls[0]?.env?.["E2E_GROUP"], "admin");
  assert.equal(calls[0]?.env?.["PLAYWRIGHT_JSON_OUTPUT_FILE"], path.join(result.runDir, "report.json"));
  assert.equal(result.runDir, path.join(root, "artifacts/e2e", runId, "admin"));
  assert.equal(readFileSync(steleReport, "utf8"), '{"suites":[]}');
  assert.equal(JSON.parse(readFileSync(path.join(result.runDir, "run.json"), "utf8")).steps.wrap, "exited with 1");
});

// @verifies scn.runnerplaywright.d5024f11702a.unit
test("gives Playwright the variables the environment's setup wrote, then removes the environment", async () => {
  const root = project(files);
  const { runner, calls } = fakeRunner((invocation) => {
    if (invocation.command === "setup") {
      writeFileSync(path.join(invocation.env?.["STELE_RUN_DIR"] ?? "", "environment.json"), '{"E2E_APP_URL":"http://localhost:4100"}');
    }
    writesReport(invocation);
    return {};
  });
  const result = await runBatch({
    argv: stele(root, "apps/admin/journeys/sign-in.spec.ts"),
    config: config(root, { setup: ["setup", "{runDir}"], teardown: ["teardown", "{runId}"] }),
    environment: {},
    processRunner: runner,
    log: () => {},
  });
  assert.equal(result.exitCode, 0);
  assert.deepEqual(calls.map((call) => call.command), ["setup", "pnpm", "teardown"]);
  assert.equal(calls[0]?.args[0], result.runDir);
  assert.equal(calls[1]?.env?.["E2E_APP_URL"], "http://localhost:4100");
});

// @verifies scn.runnerplaywright.d55e3708c9c0.unit
test("removes a failed environment by default and keeps it when the retain variable asks", async () => {
  for (const [retain, commands] of [
    [undefined, ["setup", "pnpm", "teardown"]],
    ["1", ["setup", "pnpm"]],
  ] as const) {
    const root = project(files);
    const { runner, calls } = fakeRunner((invocation) => ({ exitCode: invocation.command === "pnpm" ? 1 : 0 }));
    const result = await runBatch({
      argv: stele(root, "apps/admin/journeys/sign-in.spec.ts"),
      config: config(root, { setup: ["setup"], teardown: ["teardown"] }, { retainVariable: "STELE_E2E_RETAIN" }),
      environment: retain === undefined ? {} : { STELE_E2E_RETAIN: retain },
      processRunner: runner,
      log: () => {},
    });
    assert.equal(result.exitCode, 1);
    assert.deepEqual(calls.map((call) => call.command), commands);
  }
});

// @verifies scn.runnerplaywright.a46678f4906b.unit
test("reports a batch whose environment did not start as incomplete", async () => {
  const root = project(files);
  const { runner, calls } = fakeRunner((invocation) => ({ exitCode: invocation.command === "setup" ? 5 : 0 }));
  const steleReport = path.join(root, "stele.json");
  const result = await runBatch({
    argv: stele(root, "apps/admin/journeys/sign-in.spec.ts"),
    config: config(root, { setup: ["setup"], teardown: ["teardown"] }),
    environment: { PLAYWRIGHT_JSON_OUTPUT_FILE: steleReport },
    processRunner: runner,
    log: () => {},
  });
  assert.equal(result.exitCode, 5);
  assert.equal(result.reported, false);
  assert.equal(existsSync(steleReport), false);
  assert.deepEqual(calls.map((call) => call.command), ["setup", "teardown"]);
});

// @verifies scn.runnerplaywright.1887d81ecc83.unit
test("exits with 130 when the batch is interrupted", async () => {
  const root = project(files);
  const controller = new AbortController();
  const { runner } = fakeRunner(() => {
    controller.abort();
    return { exitCode: 143, signal: "SIGTERM" };
  });
  const result = await runBatch({
    argv: stele(root, "apps/shop/journeys/pay.spec.ts"),
    config: config(root),
    environment: {},
    processRunner: runner,
    signal: controller.signal,
    log: () => {},
  });
  assert.equal(result.exitCode, 130);
});

// @verifies scn.runnerplaywright.eae87b5364f9.unit
test("keeps JSON and forwards one explicit local companion reporter", async () => {
  const root = project(files);
  const argv = stele(root, "apps/admin/journeys/sign-in.spec.ts");
  const reporter = "--reporter=json," + path.join(root, "local reporter.mjs");
  const { runner, calls } = fakeRunner(invocation => {
    writesReport(invocation);
    return { exitCode: 0 };
  });
  const report = path.join(root, "report.json");
  const options = { config: config(root), environment: { PLAYWRIGHT_JSON_OUTPUT_FILE: report },
    processRunner: runner, log: () => {} };
  const result = await runBatch({ ...options, argv: [...argv.slice(0, -1), reporter] });
  assert.equal(result.exitCode, 0);
  assert.ok(existsSync(report));
  assert.deepEqual(calls[0]?.args.slice(-5, -2), ["--grep", argv[2], reporter]);
  for (const invalid of ["--reporter=json,relative.js", reporter + ",list", "--reporter=json,"]) {
    assert.throws(() => runBatch({ ...options, argv: [...argv.slice(0, -1), invalid] }), /absolute companion/);
  }
  assert.equal(calls.length, 1);
});
