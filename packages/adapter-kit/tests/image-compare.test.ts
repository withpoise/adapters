/**
 * The judgement of a capture, ported from a pilot project, on synthetic images: what matches, what is mismatched and
 * why, and the helpers that crop and measure renders.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import {
COMPONENT_TOLERANCE,
comparePngs,
judge,
SCREEN_STRUCTURE_TOLERANCE,
SCREEN_TOLERANCE,
sizeMismatch,
structureMismatch,
trimUniformBorder,
} from "../src/index.ts";

type Rgb = [number, number, number];

/** A white image with filled rectangles. */
function image(
width: number,
height: number,
boxes: { x: number; y: number; w: number; h: number; rgb: Rgb }[] = [],
) {
const png = new PNG({ width, height });
png.data.fill(255);
for (const box of boxes) {
  for (let y = box.y; y < box.y + box.h; y += 1) {
    for (let x = box.x; x < box.x + box.w; x += 1) {
      const index = (y * width + x) * 4;
      [png.data[index], png.data[index + 1], png.data[index + 2]] = box.rgb;
    }
  }
}
return PNG.sync.write(png);
}

const yellow: Rgb = [250, 196, 46];
const button = image(129, 48, [
{ x: 0, y: 0, w: 129, h: 48, rgb: yellow },
{ x: 40, y: 18, w: 49, h: 12, rgb: [20, 20, 24] },
]);

// @verifies scn.adapterkit.4b462baa61cc.unit
test('matches an identical render with no differing pixels', () => {
  const comparison = comparePngs(button, button);
  assert.equal(comparison.mismatchedPixels, 0);
  assert.equal(comparison.ratio, 0);
  assert.equal(judge(comparison, COMPONENT_TOLERANCE, { checkSize: true }), 'matched');
  assert.equal(structureMismatch(button, button), 0);
});
// @verifies scn.adapterkit.4b462baa61cc.unit
test('reports a render in other colours as mismatched and marks the pixels in the diff', () => {
  const grey = image(129, 48, [
    { x: 0, y: 0, w: 129, h: 48, rgb: [236, 238, 240] },
    { x: 40, y: 18, w: 49, h: 12, rgb: [20, 20, 24] },
  ]);
  const comparison = comparePngs(button, grey);
  assert.ok(comparison.ratio > COMPONENT_TOLERANCE, `ratio ${comparison.ratio}`);
  assert.equal(judge(comparison, COMPONENT_TOLERANCE), 'mismatched');
  const diff = PNG.sync.read(comparison.diff);
  assert.deepEqual([diff.width, diff.height], [129, 48]);
  // pixelmatch paints differing pixels red.
  assert.deepEqual([...diff.data.subarray(0, 3)], [255, 0, 0]);
});
// @verifies scn.adapterkit.4b462baa61cc.unit
test('reports a component off in size as mismatched even when its pixels mostly agree', () => {
  const smaller = image(68, 40, [{ x: 0, y: 0, w: 68, h: 40, rgb: yellow }]);
  const comparison = comparePngs(button, smaller);
  assert.equal(sizeMismatch(comparison), 'width');
  assert.equal(
    judge({ ...comparison, ratio: 0 }, COMPONENT_TOLERANCE, { checkSize: true }),
    'mismatched',
  );
  // A size within 10 % or 4 px is not a mismatch by itself.
  assert.equal(
    sizeMismatch({ expected: { width: 129, height: 48 }, actual: { width: 132, height: 46 } }),
    undefined,
  );
});
// @verifies scn.adapterkit.4b462baa61cc.unit
test('reports a screen whose layout moved as mismatched although its colours are the page colour', () => {
  const page: Rgb = [242, 244, 246];
  const design = image(400, 300, [
    { x: 0, y: 0, w: 400, h: 300, rgb: page },
    { x: 20, y: 20, w: 360, h: 40, rgb: [255, 255, 255] },
    { x: 20, y: 80, w: 170, h: 200, rgb: [255, 255, 255] },
  ]);
  const moved = image(400, 300, [
    { x: 0, y: 0, w: 400, h: 300, rgb: page },
    { x: 210, y: 80, w: 170, h: 200, rgb: [255, 255, 255] },
  ]);
  const comparison = comparePngs(design, moved, { background: 'dominant' });
  const structure = structureMismatch(design, moved);
  assert.ok(structure > SCREEN_STRUCTURE_TOLERANCE, `structure ${structure}`);
  assert.equal(
    judge(comparison, SCREEN_TOLERANCE, {
      structure,
      structureTolerance: SCREEN_STRUCTURE_TOLERANCE,
    }),
    'mismatched',
  );
});

test('measures the ratio over content, not the empty canvas around a small component', () => {
  const dot = image(10, 10, [{ x: 0, y: 0, w: 10, h: 10, rgb: [0, 0, 0] }]);
  const otherDot = image(400, 400, [{ x: 300, y: 300, w: 10, h: 10, rgb: [0, 0, 0] }]);
  assert.equal(comparePngs(dot, otherDot).ratio, 1);
});

test('trims the uniform background around what the story drew', () => {
  const padded = image(100, 80, [
    { x: 0, y: 0, w: 100, h: 80, rgb: [249, 250, 251] },
    { x: 30, y: 20, w: 40, h: 10, rgb: yellow },
  ]);
  const trimmed = PNG.sync.read(trimUniformBorder(padded));
  assert.deepEqual([trimmed.width, trimmed.height], [40, 10]);
});

test('keeps an image that is all background', () => {
  const blank = image(20, 20);
  assert.equal(trimUniformBorder(blank), blank);
});
