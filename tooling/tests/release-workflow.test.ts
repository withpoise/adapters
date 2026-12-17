import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { packagePaths } from "../release.ts";

const repository = path.resolve(import.meta.dirname, "..", "..");
const workflow = readFileSync(path.join(repository, ".github", "workflows", "release.yml"), "utf8");

/** The workflow without comments, so a comment can neither satisfy nor fail a check. */
const code = workflow
  .split("\n")
  .filter((line) => !line.trimStart().startsWith("#"))
  .join("\n");

/** A top-level block of the workflow: its key line and the indented lines below it. */
function block(key: string): string {
  const match = new RegExp(`^${key}:\\n((?:[ ]+.*\\n|\\n)*)`, "mu").exec(`${code}\n`);
  assert.ok(match, `the workflow has a top-level ${key}`);
  return match[1] ?? "";
}

/** The job's steps, in order, each as its text. */
const steps = code
  .slice(code.indexOf("    steps:\n"))
  .split(/\n(?=      - )/u)
  .slice(1);

function stepIndex(pattern: RegExp): number {
  const index = steps.findIndex((step) => pattern.test(step));
  assert.notEqual(index, -1, `a step matches ${String(pattern)}`);
  return index;
}

// @verifies scn.packagedistribution.ab98daa78f87.unit
test("the release verifies a pushed or existing tag and limits the package secret to publishing and privacy checks", () => {
  assert.match(block("on"), /push:\n    tags:\n      - "v\*"/u);
  assert.match(block("on"), /workflow_dispatch:\n    inputs:\n      tag:/u);
  assert.match(code, /github.ref == 'refs\/heads\/main'/u);
  assert.match(code, /RELEASE_TAG: \$\{\{ inputs.tag \|\| github.ref_name \}\}/u);
  assert.equal(block("permissions").trim(), "contents: read");
  assert.equal(code.match(/secrets\.STELE_PACKAGES_TOKEN/gu)?.length, 2);
  assert.doesNotMatch(code, /secrets\.GITHUB_TOKEN/u);
  assert.match(code, /GH_TOKEN: \$\{\{ secrets\.STELE_RELEASE_TOKEN \}\}/u);
  // On the maintainer's Mac, never a hosted macOS runner.
  assert.match(code, /runs-on: \[self-hosted, stele-mac\]/u);
  assert.doesNotMatch(code, /macos-/u);

  const onMain = stepIndex(/git merge-base --is-ancestor "\$commit" origin\/main/u);
  const guard = steps[onMain] ?? "";
  assert.match(guard, /git rev-parse --verify "refs\/tags\/\$\{RELEASE_TAG\}\^\{commit\}"/u);
  assert.match(guard, /git checkout --detach "\$commit"/u);
  assert.match(guard, /"\$commit" == "\$GITHUB_SHA"/u);
  const verify = stepIndex(/run: pnpm verify$/mu);
  const channel = stepIndex(/node tooling\/release\.ts --tag "\$RELEASE_TAG"/u);
  const publish = stepIndex(/pnpm -r publish/u);
  const privacy = stepIndex(/run: node tooling\/release\.ts --check-private$/mu);
  assert.ok(onMain < verify && verify < channel && channel < publish && publish < privacy, "main guard, full checks, tag check, publish, then the privacy check");
  assert.equal(steps.filter((step) => /pnpm -r publish|npm publish/u.test(step)).length, 1, "one publishing step");
  assert.match(steps[privacy] ?? "", /GH_TOKEN: \$\{\{ secrets\.STELE_PACKAGES_TOKEN \}\}/u);

  const publishing = steps[publish] ?? "";
  assert.match(publishing, /NODE_AUTH_TOKEN: \$\{\{ secrets\.STELE_PACKAGES_TOKEN \}\}/u);
  assert.match(publishing, /--tag "\$DIST_TAG"/u);
  assert.match(publishing, /DIST_TAG: \$\{\{ steps\.channel\.outputs\.dist_tag \}\}/u);
  assert.match(publishing, /--registry https:\/\/npm\.pkg\.github\.com$/mu);
  const setupNode = steps[stepIndex(/uses: actions\/setup-node@/u)] ?? "";
  assert.match(setupNode, /registry-url: https:\/\/npm\.pkg\.github\.com$/mu);
  assert.match(setupNode, /scope: "@jensvansteen"$/mu);

  // No other registry, and no other token reaches the publish.
  const registries = [...code.matchAll(/https?:\/\/([a-z0-9.-]+)/gu)].map((match) => match[1]);
  assert.deepEqual([...new Set(registries)], ["npm.pkg.github.com"]);
  assert.doesNotMatch(code, /npmjs|NPM_TOKEN/u);
  assert.equal(code.match(/NODE_AUTH_TOKEN/gu)?.length, 1);
});

const script = path.resolve(import.meta.dirname, "..", "release.ts");

/** Runs the privacy check against a fake `gh` that answers each package's visibility. */
function checkPrivate(visibilities: Record<string, string | null>): { status: number | null; stdout: string; stderr: string } {
  const bin = mkdtempSync(path.join(tmpdir(), "stele-adapters-gh-"));
  try {
    // `gh api <path> --jq .visibility`: a null visibility answers 404 on every path.
    const answers = Object.fromEntries(
      Object.entries(visibilities).flatMap(([name, visibility]) => packagePaths(name).map((candidate) => [candidate, visibility])),
    );
    writeFileSync(path.join(bin, "answers.json"), JSON.stringify(answers));
    writeFileSync(
      path.join(bin, "gh"),
      `#!/usr/bin/env node
const answers = JSON.parse(require("node:fs").readFileSync(${JSON.stringify(path.join(bin, "answers.json"))}, "utf8"));
const [command, route, jq, query] = process.argv.slice(2);
if (command !== "api" || jq !== "--jq" || query !== ".visibility" || !process.env.GH_TOKEN) process.exit(2);
const visibility = answers[route];
if (visibility === undefined || visibility === null) { console.error("gh: Not Found (HTTP 404)"); process.exit(1); }
console.log(visibility);
`,
    );
    chmodSync(path.join(bin, "gh"), 0o755);
    const result = spawnSync(process.execPath, [script, "--check-private"], {
      env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env["PATH"] ?? ""}`, GH_TOKEN: "workflow-token" },
      encoding: "utf8",
    });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
}

const published = [
  "@jensvansteen/stele-adapter-kit",
  "@jensvansteen/stele-runner-maestro",
  "@jensvansteen/stele-runner-playwright",
  "@jensvansteen/stele-ui-figma",
  "@jensvansteen/stele-ui-paper",
  "@jensvansteen/stele-web-capture",
];

// @verifies scn.packagedistribution.ab98daa78f87.unit
test("the release fails after publishing unless every package is private, naming each one that is not", () => {
  const allPrivate = Object.fromEntries(published.map((name) => [name, "private"]));
  const passed = checkPrivate(allPrivate);
  assert.equal(passed.status, 0, passed.stderr);

  const failed = checkPrivate({ ...allPrivate, "@jensvansteen/stele-ui-paper": "public", "@jensvansteen/stele-web-capture": "internal" });
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /@jensvansteen\/stele-ui-paper is public, not private/u);
  assert.match(failed.stderr, /@jensvansteen\/stele-web-capture is internal, not private/u);
  assert.doesNotMatch(failed.stderr, /stele-ui-figma/u);

  // A visibility it cannot read fails too, rather than passing unchecked.
  const unreadable = checkPrivate({ ...allPrivate, "@jensvansteen/stele-adapter-kit": null });
  assert.equal(unreadable.status, 1);
  assert.match(unreadable.stderr, /@jensvansteen\/stele-adapter-kit: its visibility on GitHub Packages could not be read/u);

  // npm packages are listed under their name without the owner's scope first.
  assert.deepEqual(packagePaths("@jensvansteen/stele-ui-paper"), [
    "/users/jensvansteen/packages/npm/stele-ui-paper",
    "/users/jensvansteen/packages/npm/%40jensvansteen%2Fstele-ui-paper",
  ]);
});
