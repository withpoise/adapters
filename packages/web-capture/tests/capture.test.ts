import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { PNG } from "pngjs";
import { type ImplementationRenderer, judgeCapture, renderImplementation, ServiceUnavailableError, unreachableService } from "../src/capture.ts";
import { parseWebCaptureConfig } from "../src/config.ts";

function solid(width: number, height: number, rgb: [number, number, number]): Buffer {
  const png = new PNG({ width, height });
  for (let index = 0; index < png.data.length; index += 4) {
    png.data.set([...rgb, 255], index);
  }
  return PNG.sync.write(png);
}

function fakeRenderer(calls: unknown[]): ImplementationRenderer {
  return {
    story: (...args) => {
      calls.push({ story: args });
      return Promise.resolve(solid(20, 10, [1, 2, 3]));
    },
    screen: (options) => {
      calls.push({ screen: options });
      return Promise.resolve(solid(40, 30, [4, 5, 6]));
    },
    close: () => Promise.resolve(),
  };
}

test("renders a story at the design's width and a screen at the variant's viewport as its user", async () => {
  const calls: unknown[] = [];
  const config = parseWebCaptureConfig({ storybookUrl: "http://sb", appUrl: "http://app" }, {}, "adapter.json");
  const story = await renderImplementation({ kind: "component", implementation: { story: { id: "a--b" } } }, solid(100, 10, [0, 0, 0]), {}, "storybook", fakeRenderer(calls), config);
  assert.equal(story.tolerance, 0.04);
  const screen = await renderImplementation(
    { kind: "screen", implementation: { route: "/rents", user: "resident@example.com", tolerance: 0.2 } },
    solid(40, 30, [0, 0, 0]),
    { viewport: { width: 1440, height: 1000 } },
    "desktop",
    fakeRenderer(calls),
    config,
  );
  assert.equal(screen.tolerance, 0.2);
  assert.deepEqual(calls, [
    { story: ["http://sb", "a--b", undefined, 160] },
    { screen: { appUrl: "http://app", route: "/rents", viewport: { width: 1440, height: 1000 }, user: "resident@example.com" } },
  ]);
  const bare = parseWebCaptureConfig({}, {}, "adapter.json");
  await assert.rejects(renderImplementation({ kind: "component", implementation: { story: { id: "a--b" } } }, solid(1, 1, [0, 0, 0]), {}, "s", fakeRenderer([]), bare), ServiceUnavailableError);
});

test("judges an implementation against the design and writes the three images", () => {
  const root = mkdtempSync(path.join(tmpdir(), "web-capture-"));
  const matched = judgeCapture({ root, directory: "out/a", captureId: "a", expected: solid(20, 10, [9, 9, 9]), actual: solid(20, 10, [9, 9, 9]), kind: "component", tolerance: 0.04, structureTolerance: 0.35 });
  assert.equal(matched.status, "matched");
  const mismatched = judgeCapture({ root, directory: "out/b", captureId: "b", expected: solid(20, 10, [9, 9, 9]), actual: solid(20, 10, [200, 20, 20]), kind: "screen", tolerance: 0.08, structureTolerance: 0.35 });
  assert.equal(mismatched.status, "mismatched");
  assert.equal(mismatched.diff?.metric, "mismatched-pixel-ratio");
  assert.ok(readFileSync(path.join(root, mismatched.diff?.ref ?? "")).length > 0);
});

test("names the first service a capture needs that does not answer", async () => {
  assert.equal(await unreachableService(["component-set"], { storybookUrl: "http://127.0.0.1:9" }), "storybook is unavailable at http://127.0.0.1:9");
  assert.equal(await unreachableService(["surface-set"], {}), "app is unavailable at (no URL)");
  assert.equal(await unreachableService([], {}), undefined);
});
