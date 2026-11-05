import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { PNG } from "pngjs";
import { nativeScreenshot } from "../src/native.ts";
import { parseWebCaptureConfig } from "../src/config.ts";
import { browserScopeKinds, unreachableService, renderImplementation, judgeCapture } from "../src/capture.ts";

const image = PNG.sync.write(new PNG({ width: 8, height: 8 }));
const hook = { command: ["native-test", "literal;argument"], cwd: ".", timeoutMs: 1000 };
const success = { exitCode: 0, signal: null, timedOut: false, stdout: "", stderr: "" } as const;

// @verifies scn.nativecapture.3d38a6d16e83.unit
test("native commands receive selection and isolated output; images use existing comparison", async () => {
  const directories: string[] = [];
  for (const platform of ["ios", "android"]) {
    const actual = await nativeScreenshot(hook, "sign-in", "dark", { platform, theme: "dark", device: "test-device" }, async (invocation) => {
      assert.deepEqual(invocation.args, ["literal;argument"]);
      assert.equal(invocation.timeoutMs, 1000);
      assert.equal(invocation.env?.["STELE_CAPTURE_ROUTE"], "sign-in");
      assert.equal(invocation.env?.["STELE_CAPTURE_VARIANT"], "dark");
      assert.equal(JSON.parse(invocation.env?.["STELE_CAPTURE_ENVIRONMENT"] ?? "{}").platform, platform);
      const directory = invocation.env?.["STELE_CAPTURE_OUTPUT"] ?? "";
      assert.ok(!directories.includes(directory));
      directories.push(directory);
      await writeFile(path.join(directory, "actual.png"), image);
      return success;
    });
    assert.deepEqual(actual, image);
  }
  assert.ok(directories.every((directory) => !existsSync(directory)));
});

// @verifies scn.nativecapture.88eaa10e535c.unit
test("failed, timed out, missing and invalid images cannot produce a capture", async () => {
  for (const failure of ["exit", "timeout", "missing", "invalid"]) {
    let directory = "";
    await assert.rejects(nativeScreenshot(hook, "login", "phone", { platform: "ios" }, async (invocation) => {
      directory = invocation.env?.["STELE_CAPTURE_OUTPUT"] ?? "";
      if (failure === "invalid") await writeFile(path.join(directory, "actual.png"), "invalid");
      return { ...success, exitCode: failure === "exit" ? 1 : 0, timedOut: failure === "timeout" };
    }));
    assert.equal(existsSync(directory), false);
  }
});

test("strict native configuration and missing platform hook", async () => {
  for (const nativeCapture of [[], { web: hook }, { ios: { ...hook, timeoutMs: -1 } }, { ios: { ...hook, command: [] } }]) {
    assert.throws(() => parseWebCaptureConfig({ nativeCapture }, {}, "test.json"));
  }
  const config = parseWebCaptureConfig({ nativeCapture: { ios: hook } }, {}, "test.json");
  const renderer = { story: async () => image, screen: async () => { throw new Error("browser must not run"); }, close: async () => {} };
  await assert.rejects(renderImplementation({ kind: "screen", implementation: { route: "login" } }, image, { platform: "android" }, "phone", renderer, config), /nativeCapture.android/);
});

test("native rendering runs a real hook without browser URL or viewport and compares PNGs", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const root = await mkdtemp(path.join(tmpdir(), "stele-native-test-"));
  try {
    for (const platform of ["ios", "android"]) {
      const config = parseWebCaptureConfig({ nativeCapture: { [platform]: { command: [process.execPath, "-e", `require('node:fs').writeFileSync(require('node:path').join(process.env.STELE_CAPTURE_OUTPUT, 'actual.png'), Buffer.from('${image.toString("base64")}', 'base64'))`] } } }, {}, "test.json");
      const renderer = { story: async () => { throw new Error("unexpected browser"); }, screen: async () => { throw new Error("unexpected browser"); }, close: async () => {} };
      const rendered = await renderImplementation({ kind: "screen", implementation: { route: "sign-in" } }, image, { platform }, "phone", renderer, config);
      const result = judgeCapture({ root, directory: platform, captureId: platform, expected: image, actual: rendered.actual, kind: "screen", tolerance: rendered.tolerance, structureTolerance: config.tolerances.screenStructure });
      assert.equal(result.status, "matched");
      assert.ok(result.actual?.digest.startsWith("sha256:"));
      assert.ok(result.diff);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

// @verifies scn.nativecapture.3d38a6d16e83.unit
test("native-only selections bypass HTTP even when their scope also plans web variants", async () => {
  const scope = {
    id: "ui.screens.0123456789ab", kind: "surface-set" as const, links: {}, behavior: [],
    design: { provider: "file", locator: "design.png", digest: "sha256:" + "a".repeat(64) },
    entrypoint: { kind: "app", ref: "mapping.json" }, inputDigest: "sha256:" + "b".repeat(64),
    variants: [
      { key: "ios", environment: { platform: "ios" } },
      { key: "android", environment: { platform: "android" } },
      { key: "web", environment: { platform: "web" } },
    ],
  };
  const capture = (platform: string) => ({
    id: `${scope.id}.screen.${platform}.render`, scope: scope.id, member: "screen", variant: platform,
    kind: "render" as const, environment: { platform }, designDigest: scope.design.digest,
    inventoryDigest: "sha256:" + "c".repeat(64), inputDigest: scope.inputDigest,
  });
  for (const captures of [[capture("ios")], [capture("android")], [capture("ios"), capture("android")]]) {
    const kinds = browserScopeKinds({ scopes: [scope, { ...scope, id: "ui.other.0123456789ab" }], captures });
    assert.deepEqual(kinds, []);
    assert.equal(await unreachableService(kinds, {}), undefined);
  }
  assert.deepEqual(browserScopeKinds({ scopes: [scope], captures: [capture("ios"), capture("web")] }), ["surface-set"]);
  assert.deepEqual(browserScopeKinds({ scopes: [scope], captures: [capture("chromium")] }), ["surface-set"]);
  assert.deepEqual(browserScopeKinds({ scopes: [{ ...scope, kind: "component-set" }], captures: [capture("ios")] }), ["component-set"]);
  assert.deepEqual(browserScopeKinds({ scopes: [scope] }), ["surface-set"]);
  assert.deepEqual(browserScopeKinds({ scopes: [scope], captures: [] }), ["surface-set"]);
  assert.deepEqual(browserScopeKinds({ scopes: [{ ...scope, variants: [] }] }), ["surface-set"]);
  assert.deepEqual(browserScopeKinds({ scopes: [{ ...scope, variants: scope.variants.slice(0, 2) }] }), []);
});
