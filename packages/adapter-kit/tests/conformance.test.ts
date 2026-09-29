import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import {
  parseSteleArguments,
  type PlaywrightReport,
  readUiRequest,
  reportTests,
  shapedReport,
  type UiAdapterInventory,
  type UiAdapterResult,
  writeMedia,
} from "../src/index.ts";
import { fixture, readFixture, skipWithoutStele } from "./fixtures.ts";

const root = "/work/shop";

function schema(name: string): object {
  return readFixture<object>("ui-adapter", "v1", name);
}

function validator(name: string): (value: unknown) => string[] {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const validate = ajv.compile(schema(name));
  return (value) => (validate(value) ? [] : (validate.errors ?? []).map((error) => `${error.instancePath} ${error.message ?? ""}`));
}

// @verifies scn.adapterkit.6d0028cfd3b1.unit
test("reads the arguments Stele recorded for a runner batch", { skip: skipWithoutStele }, () => {
  const invocation = readFixture<{ arguments: string[]; environment: Record<string, string> }>(
    "test-runner",
    "v1",
    "invocation.json",
  );
  const selection = parseSteleArguments(invocation.arguments.map((argument) => argument.replaceAll("{root}", root)));
  assert.match(`${root}/e2e/journeys/checkout.spec.ts`, new RegExp(selection.filePattern));
  assert.doesNotMatch(`${root}/e2e/journeys/other.spec.ts`, new RegExp(selection.filePattern));
  assert.match("alpha journeys/checkout.spec.ts pays", new RegExp(selection.grep ?? ""));
  assert.equal(invocation.environment["STELE_TEST_FILE"], "e2e/journeys/checkout.spec.ts");
});

// @verifies scn.adapterkit.f5b9c2fb3af5.unit
test("reads the Playwright report as Stele reads it", { skip: skipWithoutStele }, () => {
  const report = JSON.parse(readFileSync(fixture("test-runner", "v1", "report.json"), "utf8")) as PlaywrightReport;
  const outcomes = readFixture<{ selector: string; outcome: string; reason?: string }[]>("test-runner", "v1", "outcomes.json");
  const statuses = new Map<string, Set<string>>();
  for (const reported of reportTests(report)) {
    const titles = reported.titlePath.slice(1);
    for (const outcome of outcomes) {
      if (titles.join(" ").startsWith(outcome.selector)) {
        statuses.set(outcome.selector, new Set([...(statuses.get(outcome.selector) ?? []), reported.status]));
      }
    }
  }
  for (const outcome of outcomes) {
    const seen = [...(statuses.get(outcome.selector) ?? [])];
    const expected =
      outcome.reason === "test-not-executed"
        ? []
        : outcome.reason === "test-skipped"
          ? ["skipped"]
          : [outcome.outcome === "passed" ? "passed" : "failed"];
    assert.deepEqual(seen, expected, outcome.selector);
  }
});

// @verifies scn.adapterkit.892dc8e0dbc2.unit
test("writes a Playwright-shaped report that reads back as its outcomes", () => {
  const started = new Date("2026-09-29T12:00:00Z");
  const report = shapedReport({
    rootDir: root,
    project: "ios-simulator",
    startedAt: started,
    finishedAt: new Date("2026-09-29T12:01:00Z"),
    outcomes: [
      { file: "journeys/pay.spec.ts", title: "pays", status: "passed", startTime: started.toISOString(), durationMs: 10, attachments: [{ name: "video", contentType: "video/mp4", path: `${root}/video.mp4` }] },
      { file: "journeys/pay.spec.ts", title: "declines", status: "failed", startTime: started.toISOString(), durationMs: 10, error: "boom", attachments: [] },
    ],
  });
  assert.deepEqual(
    reportTests(report).map((reported) => [reported.titlePath.join(" › "), reported.status, reported.attachments.length]),
    [
      ["journeys/pay.spec.ts › pays", "passed", 1],
      ["journeys/pay.spec.ts › declines", "failed", 0],
    ],
  );
});

// @verifies scn.adapterkit.0c56c52ed4cc.unit
test("reads the UI requests Stele recorded", { skip: skipWithoutStele }, () => {
  const directory = fixture("ui-adapter", "v1");
  const discover = readUiRequest(directory, "discover-request.json");
  const capture = readUiRequest(directory, "capture-request.json");
  assert.equal(discover.scopes[0]?.inventory?.startsWith("artifacts/ui/"), true);
  assert.equal(capture.captures?.length, 5);
  const validate = validator("request.schema.json");
  assert.deepEqual(validate(discover), []);
  assert.deepEqual(validate(capture), []);
});

// @verifies scn.adapterkit.0c56c52ed4cc.unit
test("writes an inventory and a result that match Stele's schemas", { skip: skipWithoutStele }, () => {
  const project = mkdtempSync(path.join(tmpdir(), "adapter-kit-"));
  after(() => {
    rmSync(project, { recursive: true, force: true });
  });
  const capture = readUiRequest(fixture("ui-adapter", "v1"), "capture-request.json");
  const png = readFileSync(fixture("ui-adapter", "v1", "project", "design", "checkout.png"));
  const inventory: UiAdapterInventory = {
    schemaVersion: 1,
    scope: capture.scopes[0]?.id ?? "",
    provider: "kit",
    providerVersion: "0.1.0",
    members: [{ key: "cart", kind: "checkpoint", order: 1, title: "Cart", sourceDigest: `sha256:${"1".repeat(64)}`, variants: { light: ["render"] } }],
  };
  const result: UiAdapterResult = {
    schemaVersion: 1,
    provider: "kit",
    providerVersion: "0.1.0",
    captures: (capture.captures ?? []).map((wanted) => ({
      capture: wanted.id,
      scope: wanted.scope,
      member: wanted.member,
      status: "matched",
      inventoryDigest: wanted.inventoryDigest,
      designDigest: wanted.designDigest,
      inputDigest: wanted.inputDigest,
      revision: capture.revision,
      environment: { ...wanted.environment, platform: "kit" },
      expected: writeMedia(project, `${capture.outputDir ?? ""}/${wanted.id}.expected.png`, png, "image/png"),
      actual: writeMedia(project, `${capture.outputDir ?? ""}/${wanted.id}.actual.png`, png, "image/png"),
    })),
  };
  assert.deepEqual(validator("inventory.schema.json")(inventory), []);
  assert.deepEqual(validator("result.schema.json")(result), []);
  assert.deepEqual(validator("inventory.schema.json")(readFixture("ui-adapter", "v1", "inventory.json")), []);
  assert.deepEqual(validator("result.schema.json")(readFixture("ui-adapter", "v1", "result.json")), []);
  assert.deepEqual(result.captures[0]?.expected?.width, 4);
});
