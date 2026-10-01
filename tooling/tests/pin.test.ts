import assert from "node:assert/strict";
import { test } from "node:test";
import { checkoutProblem, gitEnvironment, installedProblem, parsePin, releaseProblem } from "../pin.ts";

const commit = "a".repeat(40);
const pinned = {
  package: "stele-spec",
  version: "0.1.0-rc.14",
  repository: "jensvansteen/stele",
  sourceCommit: commit,
  release: { tag: "v0.1.0-rc.14", asset: "stele-spec-0.1.0-rc.14.tgz", sha256: "b".repeat(64) },
};

test("reads a pin with a release or a commit only", () => {
  assert.deepEqual(parsePin(pinned), pinned);
  assert.equal(parsePin({ ...pinned, release: null }).release, null);
});

test("rejects a pin with an unknown field or an invalid value", () => {
  for (const [change, message] of [
    [{ mirror: "x" }, /mirror is not a field/],
    [{ package: "stele" }, /package must be stele-spec or @jensvansteen\/stele-spec/],
    [{ version: "latest" }, /version must be an exact version/],
    [{ repository: "stele" }, /repository must be owner\/name/],
    [{ sourceCommit: "abc" }, /sourceCommit must be a full commit hash/],
    [{ release: "v1" }, /release must be null or an object/],
    [{ release: { ...pinned.release, url: "x" } }, /release.url is not a field/],
    [{ release: { ...pinned.release, tag: "" } }, /release.tag must be a tag/],
    [{ release: { ...pinned.release, asset: "stele.zip" } }, /release.asset must be a tarball/],
    [{ release: { ...pinned.release, sha256: "abc" } }, /release.sha256 must be a SHA-256/],
  ] as const) {
    assert.throws(() => parsePin({ ...pinned, ...change }), message);
  }
  assert.throws(() => parsePin([]), /must be an object/);
});

// @verifies scn.adapterkit.b3243f6342ca.unit
test("refuses a checkout at another commit", () => {
  assert.match(checkoutProblem(parsePin(pinned), "c".repeat(40), "") ?? "", /the pin needs a{40}/);
  assert.match(checkoutProblem(parsePin(pinned), commit, " M go.mod") ?? "", /tracked changes/);
  assert.equal(checkoutProblem(parsePin(pinned), commit, ""), undefined);
});

// @verifies scn.adapterkit.b3243f6342ca.unit
test("refuses a release asset with another digest", () => {
  const pin = parsePin(pinned);
  assert.match(releaseProblem(pin, "c".repeat(64)) ?? "", /the pin needs b{64}/);
  assert.equal(releaseProblem(pin, "b".repeat(64)), undefined);
  assert.match(releaseProblem({ ...pin, release: null }, "") ?? "", /names no release/);
});

// @verifies scn.adapterkit.b3243f6342ca.unit
test("reports an installed Stele that does not match the pin", () => {
  const pin = parsePin(pinned);
  const receipt = { version: pin.version, sourceCommit: commit, installedFrom: "release" as const, packageSha256: "b".repeat(64) };
  assert.equal(installedProblem(pin, pin.version, receipt), undefined);
  assert.match(installedProblem(pin, "0.1.0-rc.13", receipt) ?? "", /installed stele-spec 0.1.0-rc.13/);
  assert.match(installedProblem(pin, pin.version, { ...receipt, sourceCommit: "c".repeat(40) }) ?? "", /is from c{40}/);
  assert.match(installedProblem(pin, pin.version, { ...receipt, packageSha256: "c".repeat(64) }) ?? "", /not the pinned release/);
  assert.equal(installedProblem(pin, pin.version, { ...receipt, installedFrom: "checkout", packageSha256: "x" }), undefined);
});

// @verifies scn.packagedistribution.898b44331206.unit
test("reads core under its current or renamed package and reports under that name", () => {
  const renamed = parsePin({ ...pinned, package: "@jensvansteen/stele-spec" });
  assert.equal(renamed.package, "@jensvansteen/stele-spec");
  assert.equal(parsePin(pinned).package, "stele-spec");
  const receipt = { version: renamed.version, sourceCommit: commit, installedFrom: "release" as const, packageSha256: "b".repeat(64) };
  assert.equal(installedProblem(renamed, renamed.version, receipt), undefined);
  assert.equal(installedProblem(renamed, "0.1.0-rc.13", receipt), "installed @jensvansteen/stele-spec 0.1.0-rc.13; the pin needs 0.1.0-rc.14");
  for (const other of ["@stele/spec", "stele", "@jensvansteen/stele", 7]) {
    assert.throws(() => parsePin({ ...pinned, package: other }), /package must be stele-spec or @jensvansteen\/stele-spec/);
  }
});

test("runs Git without the variables a Git hook exports", () => {
  const environment = gitEnvironment({ PATH: "/bin", GIT_DIR: "/repo/.git", GIT_INDEX_FILE: "/repo/.git/index", HOME: "/home" });
  assert.deepEqual(environment, { PATH: "/bin", HOME: "/home" });
});
