import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { collectMaestroJourneys, test as journey } from "../src/journey.ts";
import { journeyModule, project } from "./helpers.ts";

test("declares nothing outside a collection and refuses invalid declarations", () => {
  journey("opens the cart", { flow: "cart" });
  assert.throws(() => journey(" ", { flow: "cart" }), /needs a title/);
  assert.throws(() => journey("x", { flow: "Cart Promo" }), /invalid flow/);
  assert.throws(() => journey("x", { flow: "cart", env: { lower: "1" } }), /invalid flow value lower/);
});

// @verifies scn.runnermaestro.8fa1d69ea048.unit
test("collects a file's journeys in declaration order, once", async () => {
  const root = project({
    "cart.spec.ts": `import { test } from ${JSON.stringify(journeyModule)};\ntest("opens the cart", { flow: "cart" });\ntest("applies a promo code", { flow: "cart-promo", env: { CODE: "1234" } });\n`,
    "twice.spec.ts": `import { test } from ${JSON.stringify(journeyModule)};\ntest("a", { flow: "a" });\ntest("a", { flow: "b" });\n`,
    "empty.spec.ts": "export {};\n",
  });
  const journeys = await collectMaestroJourneys(path.join(root, "cart.spec.ts"));
  assert.deepEqual(journeys.map((entry) => [entry.title, entry.flow, entry.env]), [
    ["opens the cart", "cart", {}],
    ["applies a promo code", "cart-promo", { CODE: "1234" }],
  ]);
  assert.equal(await collectMaestroJourneys(path.join(root, "cart.spec.ts")), journeys);
  await assert.rejects(collectMaestroJourneys(path.join(root, "twice.spec.ts")), /declares the journey "a" twice/);
  await assert.rejects(collectMaestroJourneys(path.join(root, "empty.spec.ts")), /declares no Maestro journey/);
});
