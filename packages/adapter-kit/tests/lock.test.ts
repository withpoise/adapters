import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { acquireLock } from "../src/index.ts";

const root = mkdtempSync(path.join(tmpdir(), "adapter-kit-lock-"));
after(() => {
  rmSync(root, { recursive: true, force: true });
});

// @verifies scn.adapterkit.9022de6a97c6.unit
test("holds a machine resource for one holder at a time", async () => {
  const lock = path.join(root, "one", "simulator");
  const release = await acquireLock(lock, "run-a", "iOS simulator", () => true);
  await assert.rejects(acquireLock(lock, "run-b", "iOS simulator", () => true), /in use by run-a/);
  await release();
  const again = await acquireLock(lock, "run-b", "iOS simulator", () => true);
  await again();
});

test("takes over a lock whose owner no longer runs", async () => {
  const lock = path.join(root, "two", "simulator");
  mkdirSync(lock, { recursive: true });
  writeFileSync(path.join(lock, "owner.json"), JSON.stringify({ pid: 999999, holder: "gone", since: "x" }));
  const release = await acquireLock(lock, "run-c", "iOS simulator", () => false);
  await release();
});

test("refuses a lock that is being taken right now, and takes an abandoned one", async () => {
  const lock = path.join(root, "three", "simulator");
  mkdirSync(lock, { recursive: true });
  await assert.rejects(acquireLock(lock, "run-d", "iOS simulator"), /is being taken/);
  const old = new Date(Date.now() - 120_000);
  utimesSync(lock, old, old);
  const release = await acquireLock(lock, "run-d", "iOS simulator");
  await release();
});
