import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { journeyModule, project } from "./helpers.ts";

const repository = path.resolve(import.meta.dirname, "..", "..", "..");
const stele = path.join(repository, ".stele", "node_modules", ".bin", "stele");
const cli = path.resolve(import.meta.dirname, "..", "src", "cli.ts");

// Stand-ins for the tools a Mac provides, so the whole runner runs anywhere.
const tools: Record<string, string> = {
  "tools/build.mjs": `import { mkdirSync } from "node:fs"; mkdirSync("build/Door.app", { recursive: true });`,
  "tools/codesign.mjs": `import { writeFileSync } from "node:fs";
const args = process.argv.slice(2);
if (args[0] === "-d") writeFileSync(args[2], "<plist/>");`,
  "tools/bundle.mjs": `import { writeFileSync } from "node:fs";
writeFileSync(process.argv[2] + "/main.jsbundle", "var api = " + JSON.stringify(process.env.EXPO_PUBLIC_API_URL));`,
  "tools/simctl.mjs": `import { writeFileSync } from "node:fs";
const args = process.argv.slice(2);
if (args[0] === "list") console.log(JSON.stringify({ devices: { "iOS-26": [{ udid: "SIM-1", name: "iPhone 17", state: "Booted" }] } }));
if (args[0] === "io") { writeFileSync(args.at(-1), "mp4"); console.error("Recording started"); process.on("SIGINT", () => process.exit(0)); setInterval(() => {}, 1000); }`,
  "tools/maestro.mjs": `const flow = process.argv.find((argument) => argument.endsWith(".yaml"));
process.exit(flow.includes("broken") ? 1 : 0);`,
};

// @verifies scn.runnermaestro.7e7d59070cad.integration
test(
  "passes Stele's runner contract end to end with Maestro journeys",
  { skip: existsSync(stele) ? false : "the pinned Stele is not installed; run pnpm stele:install" },
  () => {
    let root = "";
    const node = (script: string): string[] => ["node", path.join(root, "tools", `${script}.mjs`)];
    root = project({
      ...tools,
      "app/app.config.ts": "export default {};\n",
      "e2e/journeys/door.spec.ts": `import { test } from ${JSON.stringify(journeyModule)};
// @verifies scn.door.000000000001.e2e
test("opens the door", { flow: "door" });
// @verifies scn.door.000000000002.e2e
test("fails on purpose", { flow: "broken" });
`,
      "e2e/flows/door.yaml": "appId: com.example.door\n",
      "e2e/flows/broken.yaml": "appId: com.example.door\n",
      "openspec/changes/door/specs/door/spec.md": `## ADDED Requirements

### Requirement: Open the door
Verification-ID: req.door.000000000000

The app SHALL open the door.

#### Scenario: Open the door
Verification-ID: scn.door.000000000001

- **WHEN** a resident opens the door
- **THEN** it opens

#### Scenario: Fail on purpose
Verification-ID: scn.door.000000000002

- **WHEN** a flow is broken
- **THEN** it fails
`,
    });
    writeFileSync(
      path.join(root, "stele-runner-maestro.json"),
      JSON.stringify({
        maestro: node("maestro"),
        simctl: node("simctl"),
        codesign: node("codesign"),
        app: {
          id: "com.example.door",
          root: "app",
          build: [["node", "../tools/build.mjs"]],
          product: "build/Door.app",
          nativeInputs: ["app.config.ts"],
          versionCommands: [["node", "-e", "console.log('Xcode 26')"]],
          bundle: { command: ["node", "../tools/bundle.mjs", "{app}"], values: { EXPO_PUBLIC_API_URL: "{env:APP_API_URL}" } },
        },
        groups: [{ id: "door", files: ["e2e/journeys/*.spec.ts"], flows: "e2e/flows", env: { APP_API_URL: "http://api.test" } }],
      }),
    );
    writeFileSync(
      path.join(root, "stele.config.json"),
      JSON.stringify({
        schemaVersion: 1,
        adapter: "openspec",
        change: "door",
        runners: [{ runner: "playwright", match: ["e2e/journeys/**/*.spec.ts"], cwd: "root", command: ["node", cli, "--config", path.join(root, "stele-runner-maestro.json")] }],
      }),
    );
    const run = spawnSync(stele, ["test", "--root", root, "--color", "never", "--evidence-file", "out/evidence.json"], { encoding: "utf8" });
    assert.equal(run.status, 1, run.stdout + run.stderr);
    const evidence = JSON.parse(readFileSync(path.join(root, "out", "evidence.json"), "utf8")) as {
      executions: { selector: string; outcome: string; reason: string | null; attachments?: { name: string; path: string }[] }[];
    };
    const stored = Object.fromEntries(evidence.executions.map((execution) => [execution.selector, execution]));
    assert.equal(stored["opens the door"]?.outcome, "passed");
    assert.equal(stored["fails on purpose"]?.outcome, "failed");
    const video = stored["opens the door"]?.attachments?.find((attachment) => attachment.name === "video");
    assert.match(video?.path ?? "", /^artifacts\/e2e\/stele-door-.*\/door\/maestro\/door\/recording\.mp4$/);
  },
);
