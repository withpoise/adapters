import assert from "node:assert/strict";
import { test } from "node:test";
import { pngSize } from "@jensvansteen/stele-adapter-kit";
import { PNG } from "pngjs";
import { boxDownscale, expectedPng, screenshotScale } from "../src/image.ts";
import { shot } from "./fixtures.ts";

test("averages each block into one pixel, rounding half up, and drops a partial block", () => {
  const image = { width: 3, height: 2, data: new Uint8Array([0, 0, 0, 255, 1, 1, 1, 255, 9, 9, 9, 9, 2, 2, 2, 255, 4, 4, 4, 255, 9, 9, 9, 9]) };
  assert.deepEqual(boxDownscale(image, 2), { width: 1, height: 1, data: new Uint8Array([2, 2, 2, 255]) });
});

test("turns Paper's JPEG at scale 2 into a PNG of the node's size and colour", () => {
  const png = expectedPng(shot(31, 17, [32, 140, 160]), { id: "1-0", width: 31, height: 17 });
  assert.deepEqual(pngSize(png), { width: 31, height: 17 });
  const decoded = PNG.sync.read(png);
  for (const [channel, value] of [32, 140, 160].entries()) {
    assert.ok(Math.abs((decoded.data[channel] ?? 0) - value) <= 2, `channel ${String(channel)}`);
  }
  assert.deepEqual(expectedPng(shot(31, 17, [32, 140, 160]), { id: "1-0", width: 31, height: 17 }), png, "deterministic");
});

test("takes a node at scale 2 while Paper returns it whole, and a wider one at scale 1", () => {
  assert.deepEqual([960, 1000, 1001, 1920].map((width) => screenshotScale({ width })), [2, 2, 1, 1]);
  const png = expectedPng(shot(31, 17, [32, 140, 160], 1), { id: "1-0", width: 31, height: 17 }, 1);
  assert.deepEqual(pngSize(png), { width: 31, height: 17 });
});
