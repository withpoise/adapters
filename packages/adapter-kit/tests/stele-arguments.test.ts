import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesFilePattern, parseSteleArguments, retentionFrom, steleRunId, steleTestNames } from "../src/index.ts";

test("reads the file pattern, grep, and JSON reporter Stele appends", () => {
  assert.deepEqual(parseSteleArguments(["^/x/a.spec.ts$", "--grep", "(?:^| )a(?: |$)", "--reporter=json"]), {
    filePattern: "^/x/a.spec.ts$",
    grep: "(?:^| )a(?: |$)",
  });
  assert.deepEqual(parseSteleArguments(["^/x$", "--reporter", "json", "--grep=b"]), { filePattern: "^/x$", grep: "b" });
  assert.deepEqual(parseSteleArguments(["^/x$", "-g", "c"]), { filePattern: "^/x$", grep: "c" });
});

// @verifies scn.adapterkit.e00222e983cf.unit
test("refuses options it would not forward, and anything but one file", () => {
  assert.throws(() => parseSteleArguments(["^/x$", "--workers", "2"]), /Unsupported/);
  assert.throws(() => parseSteleArguments(["^/x$", "--reporter", "html"]), /json/);
  assert.throws(() => parseSteleArguments(["--grep"]), /requires a value/);
  assert.throws(() => parseSteleArguments(["--grep", "a"]), /exactly one/);
  assert.throws(() => parseSteleArguments(["^/a$", "^/b$"]), /exactly one/);
});

test("matches a file by its path or its path with symbolic links resolved", () => {
  assert.equal(matchesFilePattern("^(?:/private/tmp/a\\.ts)$", "/tmp/a.ts", "/private/tmp/a.ts"), true);
  assert.equal(matchesFilePattern("^(?:/tmp/b\\.ts)$", "/tmp/a.ts"), false);
});

test("reads the selectors Stele sends", () => {
  assert.deepEqual(steleTestNames({ STELE_TEST_NAMES: '["a","b c"]' }), ["a", "b c"]);
  assert.equal(steleTestNames({}), undefined);
  assert.throws(() => steleTestNames({ STELE_TEST_NAMES: '[1]' }), /JSON array of strings/);
});

test("makes run IDs that name the tool and the group within the limit", () => {
  assert.equal(
    steleRunId("community-watchlist", new Date("2026-09-27T18:05:09.123Z"), "AB12cd34", 80),
    "stele-community-watchlist-20260927t180509-ab12cd34",
  );
  const long = steleRunId("x".repeat(90), new Date(0), "abcdef12");
  assert.ok(long.length <= 63);
  assert.match(long, /-19700101t000000-abcdef12$/);
});

test("removes a disposable environment by default and keeps a failed one when asked", () => {
  for (const value of [undefined, "", "0", "false"]) {
    assert.equal(retentionFrom({ STELE_RETAIN: value }, "STELE_RETAIN"), "cleanup");
  }
  assert.equal(retentionFrom({ STELE_RETAIN: "1" }, "STELE_RETAIN"), "retain-on-failure");
  assert.equal(retentionFrom({ STELE_RETAIN: "TRUE" }, "STELE_RETAIN"), "retain-on-failure");
  assert.throws(() => retentionFrom({ STELE_RETAIN: "keep" }, "STELE_RETAIN"), /STELE_RETAIN must be 1 or 0/);
});
