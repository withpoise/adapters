import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { cliFile, nativeBuildVariable, parseMaestroConfig, runMaestroBatch } from "../src/index.ts";
import { app, fakeRunner, journeyModule, project } from "./helpers.ts";

function quoteMeta(value: string): string {
  return value.replace(/[\\.+*?()|[\]{}^$]/g, "\\$&");
}

// @verifies scn.runnermaestro.015212d9636d.unit
test("takes the simulator and the native build, then runs the journeys inside the environment", async () => {
  const root = project({
    "app/app.config.ts": "export default {};\n",
    "e2e/door.spec.ts": `import { test } from ${JSON.stringify(journeyModule)};\ntest("opens the door", { flow: "door" });\n`,
  });
  const config = parseMaestroConfig(
    { app, groups: [{ id: "door", files: ["e2e/*.spec.ts"], flows: "e2e/flows", environment: { wrap: ["bootstrap", "{runId}", "--"] } }] },
    root,
  );
  const { runner, calls } = fakeRunner((invocation) => {
    if (invocation.command === "build-app") {
      mkdirSync(path.join(root, "app", "build", "Example.app"), { recursive: true });
    }
    if (invocation.command === "codesign") {
      writeFileSync(invocation.args[2] ?? "", "<plist/>");
    }
    return {};
  });
  const result = await runMaestroBatch({
    argv: [`^(?:${quoteMeta(path.join(root, "e2e", "door.spec.ts"))})$`, "--grep", "opens", "--reporter=json"],
    configFile: path.join(root, "stele-runner-maestro.json"),
    config,
    environment: {},
    processRunner: runner,
    suffix: "abc",
    log: () => {},
  });
  const wrap = calls.find((call) => call.command === "bootstrap");
  assert.ok(wrap !== undefined);
  assert.deepEqual(wrap.args.slice(2, 5), [process.execPath, cliFile, "run"]);
  assert.ok(wrap.args.includes("--grep") && wrap.args.includes(path.join(root, "e2e", "door.spec.ts")));
  assert.match(wrap.env?.[nativeBuildVariable] ?? "", /\.stele\/mobile-builds\/[0-9a-f]{24}$/);
  assert.equal(result.reported, false);
});

// @verifies scn.runnermaestro.e19236576843.unit
test("reports a batch whose simulator is held by another batch without starting the environment", async () => {
  const root = project({ "e2e/door.spec.ts": "" });
  const config = parseMaestroConfig({ app, groups: [{ id: "door", files: ["e2e/*.spec.ts"], flows: "e2e/flows", environment: { setup: ["setup"] } }] }, root);
  const lock = path.join(root, ".stele", "locks", "ios-simulator");
  mkdirSync(lock, { recursive: true });
  writeFileSync(path.join(lock, "owner.json"), JSON.stringify({ pid: process.pid, holder: "another run", since: "now" }));
  const { runner, calls } = fakeRunner(() => ({}));
  const result = await runMaestroBatch({
    argv: [`^${quoteMeta(path.join(root, "e2e", "door.spec.ts"))}$`, "--reporter=json"],
    configFile: path.join(root, "stele-runner-maestro.json"),
    config,
    environment: {},
    processRunner: runner,
    log: () => {},
  });
  assert.equal(result.exitCode, 1);
  assert.equal(calls.length, 0);
});
