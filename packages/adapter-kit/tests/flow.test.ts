import assert from "node:assert/strict";
import { test } from "node:test";
import { PNG } from "pngjs";
import { alignFlow, designToJudge, planVariants, readingOrder, thumbnailFromPng, thumbnailPng } from "../src/index.ts";

const box = (id: string, x: number, y: number, width = 100, height = 200) => ({ id, x, y, width, height });

test("reads boxes in rows by the first box's vertical centre, left to right", () => {
  const order = readingOrder([box("e", 250, 330), box("b", 125, 3), box("a", 0, 0), box("d", 0, 310), box("c", 250, -2), box("f", 900, 99, 50, 50)]);
  assert.deepEqual(
    order.map((entry) => entry.id),
    ["a", "b", "c", "f", "d", "e"],
  );
  assert.deepEqual(
    readingOrder([box("2", 0, 0), box("1", 0, 0)]).map((entry) => entry.id),
    ["1", "2"],
  );
});

// @verifies scn.designflows.b8fb0c9cf3ff.unit
test("merges the variants' orders, inserting each added checkpoint after its predecessor", () => {
  assert.deepEqual(
    alignFlow([
      { variant: "desktop", keys: ["cart", "payment", "receipt"] },
      { variant: "mobile", keys: ["cart", "menu", "payment"] },
    ]),
    ["cart", "menu", "payment", "receipt"],
  );
  assert.deepEqual(
    alignFlow([
      { variant: "desktop", keys: ["cart", "payment"] },
      { variant: "mobile", keys: ["welcome", "intro", "cart"] },
    ]),
    ["welcome", "intro", "cart", "payment"],
  );
  const planned = ["desktop", "mobile"];
  assert.deepEqual(
    planVariants("menu", planned, { mobile: "9:1" }).map((design) => design.state),
    ["missing", "present"],
  );
  assert.deepEqual(
    planVariants("receipt", planned, { desktop: "9:2" }).map((design) => design.state),
    ["present", "missing"],
  );
});

// @verifies scn.designflows.232f3972d5bf.unit
test("refuses variants that order shared checkpoints differently", () => {
  assert.throws(
    () =>
      alignFlow([
        { variant: "desktop", keys: ["cart", "payment"] },
        { variant: "mobile", keys: ["payment", "cart"] },
      ]),
    /variants desktop and mobile order checkpoints payment and cart differently/,
  );
});

test("resolves each planned variant to a design, a serving design, or a missing one", () => {
  const designs = planVariants("login", ["desktop", "tablet", "mobile"], { desktop: "2:1" }, { mobile: "Same as desktop" });
  assert.deepEqual(designs, [
    { variant: "desktop", state: "present", node: "2:1" },
    { variant: "tablet", state: "missing" },
    { variant: "mobile", state: "not-applicable", reason: "Same as desktop", servedBy: "2:1" },
  ]);
  assert.deepEqual(designToJudge("login", "figma", designs[2]), { node: "2:1" });
  assert.deepEqual(designToJudge("login", "figma", designs[1]), { unavailable: "no figma design for variant tablet" });
  const orphan = planVariants("gift", ["desktop"], {}, { desktop: "later" });
  assert.throws(() => designToJudge("gift", "figma", orphan[0]), /no figma design in any variant/);
  assert.throws(() => planVariants("x", ["dark"], { dark: "1:1" }, { dark: "why" }), /both a design and a reason/);
  assert.deepEqual(
    planVariants("icon", ["light", "dark"], { "*": "3:3" }, { dark: "inherits" }).map((design) => design.state),
    ["present", "not-applicable"],
  );
});

test("reduces an image to a thumbnail no wider than asked", () => {
  const data = new Uint8Array(130 * 20 * 4).fill(200);
  const reduced = PNG.sync.read(thumbnailPng({ width: 130, height: 20, data }, 64));
  assert.ok(reduced.width <= 64);
  assert.equal(reduced.width, 43);
  const small = PNG.sync.write(Object.assign(new PNG({ width: 10, height: 10 }), {}));
  assert.equal(thumbnailFromPng(small, 64), small);
  assert.ok(PNG.sync.read(thumbnailFromPng(PNG.sync.write(new PNG({ width: 200, height: 10 })), 64)).width <= 64);
});
