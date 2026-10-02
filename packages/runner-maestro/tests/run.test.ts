import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { reportTests } from "@jensvansteen/stele-adapter-kit";
import { grepSubject, journeyScreenshots, junitFailure, parseMaestroConfig, runJourneys } from "../src/index.ts";
import { app, fakeRunner, journeyModule, project } from "./helpers.ts";

const spec = `import { test } from ${JSON.stringify(journeyModule)};
test("opens the cart", { flow: "cart" });
test("fails on purpose", { flow: "broken" });
`;

function setup(bundle?: object) {
  const root = project({
    "e2e/cart.spec.ts": spec,
    "e2e/flows/cart.yaml": "appId: x\n",
    "e2e/flows/broken.yaml": "appId: x\n",
  });
  const config = parseMaestroConfig(
    { app: { ...app, ...(bundle === undefined ? {} : { bundle }) }, flowEnv: { APP_ID: "{appId}", API: "{env:API_URL}" }, groups: [{ id: "cart", files: ["e2e/*.spec.ts"], flows: "e2e/flows" }] },
    root,
  );
  const build = { key: "k", directory: path.join(root, "build"), app: path.join(root, "build", "Example.app"), entitlements: path.join(root, "build", "e.plist") };
  mkdirSync(build.app, { recursive: true });
  const installed: string[] = [];
  const device = {
    ensure: () => Promise.resolve("UDID-1"),
    install: (udid: string, appId: string, file: string) => {
      installed.push(`${udid} ${appId} ${path.basename(file)}`);
      return Promise.resolve();
    },
    record: (_udid: string, file: string) => {
      writeFileSync(file, "mp4");
      return Promise.resolve({ stop: () => Promise.resolve() });
    },
  };
  return { root, config, build, device, installed };
}

test("selects journeys with Stele's title pattern as Playwright's grep does", () => {
  assert.equal(grepSubject("e2e/cart.spec.ts", "opens the cart"), " ios-simulator e2e/cart.spec.ts opens the cart");
  assert.match(grepSubject("e2e/cart.spec.ts", "opens the cart"), /(?:^| )(?:opens the cart)(?: |$)/);
});

test("attaches the flow's own screenshots, and the debug steps only of a failure", () => {
  const files = ["/r/maestro/cart/takeScreenshot/home.png", "/r/maestro/cart/debug/screenshots/step-1.png"].map((file) => file.split("/").join(path.sep));
  assert.equal(journeyScreenshots(files, true).length, 1);
  assert.equal(journeyScreenshots(files, false).length, 2);
});

test("reads the failure of Maestro's JUnit report", () => {
  assert.equal(junitFailure('<testcase><failure message="Element &quot;Open&quot; not found"/></testcase>'), 'Element "Open" not found');
  assert.equal(junitFailure("<testcase><failure>Timed out</failure></testcase>"), "Timed out");
  assert.equal(junitFailure("<testcase/>"), undefined);
});

// @verifies scn.runnermaestro.5ae9f34d9ce6.unit
test("runs each selected journey recorded, installs afresh, and writes a Playwright-shaped report", async () => {
  const { root, config, build, device, installed } = setup();
  const { runner, calls } = fakeRunner((invocation) => {
    const failing = invocation.args.some((argument) => argument.endsWith("broken.yaml"));
    if (failing) {
      writeFileSync(invocation.args[invocation.args.indexOf("--output") + 1] ?? "", '<failure message="Element not found"/>');
    }
    return { exitCode: failing ? 1 : 0 };
  });
  const report = path.join(root, "runs", "report.json");
  const exitCode = await runJourneys({
    config,
    group: config.groups[0] ?? assert.fail(),
    file: path.join(root, "e2e", "cart.spec.ts"),
    runDir: path.join(root, "runs"),
    report,
    build,
    device,
    environment: { API_URL: "http://api.test" },
    runner,
    log: () => {},
  });
  assert.equal(exitCode, 1);
  assert.deepEqual(installed, ["UDID-1 com.example.app Example.app"]);
  const maestro = calls.filter((call) => call.command === "maestro");
  assert.equal(maestro.length, 2);
  assert.ok(maestro[0]?.args.includes("APP_ID=com.example.app"));
  assert.ok(maestro[0]?.args.includes("API=http://api.test"));
  const written = JSON.parse(readFileSync(report, "utf8"));
  const tests = reportTests(written);
  assert.deepEqual(tests.map((entry) => [entry.titlePath.join(" › "), entry.status, entry.attachments[0]?.name]), [
    ["e2e/cart.spec.ts › opens the cart", "passed", "video"],
    ["e2e/cart.spec.ts › fails on purpose", "failed", "video"],
  ]);
  assert.match(written.suites[0].specs[1].tests[0].results[0].errors[0].message, /Element not found/);
  assert.equal(written.suites[0].specs[0].line, 2);
});

// @verifies scn.runnermaestro.08f0c02200b0.unit
test("runs only the journeys Stele selected", async () => {
  const { root, config, build, device } = setup();
  const { runner, calls } = fakeRunner(() => ({}));
  const exitCode = await runJourneys({
    config,
    group: config.groups[0] ?? assert.fail(),
    file: path.join(root, "e2e", "cart.spec.ts"),
    grep: "(?:^| )(?:opens the cart)(?: |$)",
    runDir: path.join(root, "runs"),
    report: path.join(root, "runs", "report.json"),
    build,
    device,
    environment: { API_URL: "x" },
    runner,
    log: () => {},
  });
  assert.equal(exitCode, 0);
  assert.equal(calls.filter((call) => call.command === "maestro").length, 1);
});

// @verifies scn.runnermaestro.c7b7cb41a5fc.unit
test("exports the bundle for the environment into a copy, signs it again, and checks its values", async () => {
  for (const [writes, expected] of [
    ["http://api.test", 0],
    ["http://other", 1],
  ] as const) {
    const { root, config, build, device } = setup({ command: ["export", "{app}"], values: { EXPO_PUBLIC_API_URL: "{env:API_URL}" } });
    const { runner, calls } = fakeRunner((invocation) => {
      if (invocation.command === "export") {
        writeFileSync(path.join(invocation.args[0] ?? "", "main.jsbundle"), `var api = "${writes}";`);
      }
      return {};
    });
    const exitCode = await runJourneys({
      config,
      group: config.groups[0] ?? assert.fail(),
      file: path.join(root, "e2e", "cart.spec.ts"),
      grep: "opens the cart",
      runDir: path.join(root, "runs"),
      report: path.join(root, "runs", "report.json"),
      build,
      device,
      environment: { API_URL: "http://api.test" },
      runner,
      log: () => {},
    });
    assert.equal(exitCode, expected);
    const exported = calls.find((call) => call.command === "export");
    assert.equal(exported?.env?.["EXPO_PUBLIC_API_URL"], "http://api.test");
    assert.ok(calls.some((call) => call.command === "codesign" && call.args.includes("--force")));
    if (expected === 1) {
      const errors = JSON.parse(readFileSync(path.join(root, "runs", "report.json"), "utf8")).errors;
      assert.match(errors[0].message, /does not carry http:\/\/api.test/);
    }
  }
});
