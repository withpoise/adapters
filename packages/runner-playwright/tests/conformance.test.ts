import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { project } from "./helpers.ts";

const repository = path.resolve(import.meta.dirname, "..", "..", "..");
// Core's package under the name stele-artifact.json pins.
const steleSpec = (JSON.parse(readFileSync(path.join(repository, "stele-artifact.json"), "utf8")) as { package: string }).package;
const stele = path.join(repository, ".stele", "node_modules", ".bin", "stele");
const fixtures = path.join(repository, ".stele", "node_modules", steleSpec, "fixtures", "test-runner", "v1");
const cli = path.resolve(import.meta.dirname, "..", "src", "cli.ts");

// A stand-in for `playwright test`: it writes the report Playwright 1.63 wrote
// for the fixture's journeys, which Stele published, and exits with 1 as
// Playwright does when a test failed.
const fakePlaywright = `import { readFileSync, writeFileSync } from "node:fs";
const report = readFileSync(process.env.FIXTURE_REPORT, "utf8").replaceAll("{root}", process.env.FIXTURE_ROOT);
writeFileSync(process.env.PLAYWRIGHT_JSON_OUTPUT_FILE, report);
writeFileSync(process.env.STELE_RUN_DIR + "/arguments.json", JSON.stringify(process.argv.slice(2)));
process.exit(1);
`;

// @verifies scn.runnerplaywright.e288adc8bf3d.integration
test(
  "passes Stele's runner contract end to end",
  { skip: existsSync(fixtures) ? false : "the pinned Stele is not installed; run pnpm stele:install" },
  () => {
    const root = project({ "fake-playwright.mjs": fakePlaywright });
    cpSync(path.join(fixtures, "project"), root, { recursive: true });
    writeFileSync(
      path.join(root, "stele-runner-playwright.json"),
      JSON.stringify({
        playwright: ["node", path.join(root, "fake-playwright.mjs")],
        groups: [{ id: "checkout", files: ["e2e/journeys/**/*.spec.ts"], env: { FIXTURE_ROOT: "{configDir}", FIXTURE_REPORT: path.join(fixtures, "report.json") } }],
      }),
    );
    const configFile = path.join(root, "stele.config.json");
    writeFileSync(
      configFile,
      readFileSync(configFile, "utf8").replace('["playwright-runner"]', JSON.stringify(["node", cli, "--config", path.join(root, "stele-runner-playwright.json")])),
    );
    const run = spawnSync(stele, ["test", "--root", root, "--color", "never", "--evidence-file", "out/evidence.json"], { encoding: "utf8" });
    assert.equal(run.status, 1, run.stdout + run.stderr);
    const evidence = JSON.parse(readFileSync(path.join(root, "out", "evidence.json"), "utf8")) as {
      executions: { selector: string; outcome: string; reason: string | null; attachments?: unknown[] }[];
    };
    const expected = JSON.parse(readFileSync(path.join(fixtures, "outcomes.json"), "utf8")) as {
      selector: string; outcome: string; reason?: string; attachments?: unknown[];
    }[];
    const stored = Object.fromEntries(evidence.executions.map((execution) => [execution.selector, execution]));
    for (const outcome of expected) {
      const execution = stored[outcome.selector];
      assert.equal(execution?.outcome, outcome.outcome, outcome.selector);
      assert.equal(execution.reason ?? undefined, outcome.reason, outcome.selector);
      assert.deepEqual(execution.attachments ?? [], outcome.attachments ?? [], outcome.selector);
    }
    const runs = readdirSync(path.join(root, "artifacts", "e2e"));
    assert.equal(runs.length, 1);
    const runDir = path.join(root, "artifacts", "e2e", runs[0] ?? "", "checkout");
    const arguments_ = JSON.parse(readFileSync(path.join(runDir, "arguments.json"), "utf8")) as string[];
    assert.equal(arguments_[0], path.join(root, "e2e", "journeys", "checkout.spec.ts"));
    assert.deepEqual(arguments_.slice(1, 3), ["--grep", "(?:^| )(?:Wallet|declines|hidden|pays|refunds)(?: |$)"]);
  },
);
