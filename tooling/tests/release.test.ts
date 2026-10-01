import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { readManifests, releaseChannel } from "../release.ts";

const script = path.resolve(import.meta.dirname, "..", "release.ts");

/** A temporary repository with one package per entry. */
function repository(packages: Record<string, { name: string; version: string; private?: boolean }>): string {
  const root = mkdtempSync(path.join(tmpdir(), "stele-adapters-release-"));
  for (const [directory, manifest] of Object.entries(packages)) {
    mkdirSync(path.join(root, "packages", directory), { recursive: true });
    writeFileSync(path.join(root, "packages", directory, "package.json"), `${JSON.stringify(manifest)}\n`);
  }
  return root;
}

function lockstep(version: string): string {
  return repository({
    "adapter-kit": { name: "@jensvansteen/stele-adapter-kit", version },
    "ui-paper": { name: "@jensvansteen/stele-ui-paper", version },
    sandbox: { name: "sandbox", version: "9.9.9", private: true },
  });
}

// @verifies scn.packagedistribution.701509148cfa.unit
test("publishes a prerelease under next and a release under latest", () => {
  const prerelease = lockstep("0.2.0-rc.1");
  const release = lockstep("0.2.0");
  try {
    assert.equal(releaseChannel("v0.2.0-rc.1", readManifests(prerelease)), "next");
    assert.equal(releaseChannel("v0.2.0", readManifests(release)), "latest");
    // A private package's version never holds a release back.
    assert.deepEqual(
      readManifests(release).map((manifest) => [manifest.directory, manifest.private]),
      [["packages/adapter-kit", false], ["packages/sandbox", true], ["packages/ui-paper", false]],
    );
  } finally {
    rmSync(prerelease, { recursive: true, force: true });
    rmSync(release, { recursive: true, force: true });
  }
});

// @verifies scn.packagedistribution.cd6637d813c1.unit
test("refuses a tag that is not a version, or one a public package does not carry", () => {
  const root = repository({
    "adapter-kit": { name: "@jensvansteen/stele-adapter-kit", version: "0.2.0" },
    "ui-figma": { name: "@jensvansteen/stele-ui-figma", version: "0.1.0" },
    "ui-paper": { name: "@jensvansteen/stele-ui-paper", version: "0.2.0-rc.1" },
  });
  try {
    const manifests = readManifests(root);
    for (const tag of ["0.2.0", "v0.2", "release-0.2.0", "v0.2.0 ", "refs/tags/v0.2.0"]) {
      assert.throws(() => releaseChannel(tag, manifests), /is not a release tag/);
    }
    assert.throws(
      () => releaseChannel("v0.2.0", manifests),
      (error: Error) =>
        error.message.includes("@jensvansteen/stele-ui-figma (packages/ui-figma) is at 0.1.0") &&
        error.message.includes("@jensvansteen/stele-ui-paper (packages/ui-paper) is at 0.2.0-rc.1") &&
        !error.message.includes("stele-adapter-kit"),
    );
    // The command prints nothing on standard output and fails, so the workflow stops before publishing.
    const refused = spawnSync(process.execPath, [script, "--tag", "v0.0.0"], { encoding: "utf8" });
    assert.equal(refused.status, 1);
    assert.equal(refused.stdout, "");
    assert.match(refused.stderr, /v0\.0\.0 releases 0\.0\.0, but @jensvansteen\/stele-adapter-kit/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
