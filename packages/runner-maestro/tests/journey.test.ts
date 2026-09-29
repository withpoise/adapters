import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { collectMaestroJourneys, test as journey } from "../src/journey.ts";
import { journeyModule, project } from "./helpers.ts";

test("declares nothing outside a collection and refuses invalid declarations", () => {
  journey("opens the door", { flow: "door" });
  assert.throws(() => journey(" ", { flow: "door" }), /needs a title/);
  assert.throws(() => journey("x", { flow: "Door Lock" }), /invalid flow/);
  assert.throws(() => journey("x", { flow: "door", env: { lower: "1" } }), /invalid flow value lower/);
});

// @verifies scn.runnermaestro.8fa1d69ea048.unit
test("collects a file's journeys in declaration order, once", async () => {
  const root = project({
    "door.spec.ts": `import { test } from ${JSON.stringify(journeyModule)};\ntest("opens the door", { flow: "door" });\ntest("resets the code", { flow: "door-reset", env: { CODE: "1234" } });\n`,
    "twice.spec.ts": `import { test } from ${JSON.stringify(journeyModule)};\ntest("a", { flow: "a" });\ntest("a", { flow: "b" });\n`,
    "empty.spec.ts": "export {};\n",
  });
  const journeys = await collectMaestroJourneys(path.join(root, "door.spec.ts"));
  assert.deepEqual(journeys.map((entry) => [entry.title, entry.flow, entry.env]), [
    ["opens the door", "door", {}],
    ["resets the code", "door-reset", { CODE: "1234" }],
  ]);
  assert.equal(await collectMaestroJourneys(path.join(root, "door.spec.ts")), journeys);
  await assert.rejects(collectMaestroJourneys(path.join(root, "twice.spec.ts")), /declares the journey "a" twice/);
  await assert.rejects(collectMaestroJourneys(path.join(root, "empty.spec.ts")), /declares no Maestro journey/);
});
