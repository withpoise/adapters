import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ensureNativeBuild, lockfileImporterBlock, nativeBuildKey, parseMaestroConfig, pruneNativeBuilds } from "../src/index.ts";
import { app, fakeRunner, project } from "./helpers.ts";

test("keys the build on native inputs only, whatever order they are read in", () => {
  const inputs = [{ name: "a", content: "1" }, { name: "b", content: "2" }];
  assert.equal(nativeBuildKey(inputs), nativeBuildKey([...inputs].reverse()));
  assert.notEqual(nativeBuildKey(inputs), nativeBuildKey([{ name: "a", content: "1" }, { name: "b", content: "3" }]));
  assert.match(nativeBuildKey(inputs), /^[0-9a-f]{24}$/);
});

// @verifies scn.runnermaestro.9cb4b0d24a7c.unit
test("reads the app's block of the lockfile, not the rest of the monorepo's", () => {
  const lockfile = ["importers:", "", "  apps/admin:", "    dependencies:", "      a: 1", "  apps/mobile:", "    dependencies:", "      expo: 54", "", "packages:"].join("\n");
  assert.equal(lockfileImporterBlock(lockfile, "apps/mobile"), "  apps/mobile:\n    dependencies:\n      expo: 54\n");
  assert.throws(() => lockfileImporterBlock(lockfile, "apps/web"), /no importer apps\/web/);
});

// @verifies scn.runnermaestro.b73e1f38c10c.unit
test("builds once per native key, reuses the cached build, and removes older ones", async () => {
  const root = project({ "app/app.config.ts": "export default {};\n" });
  const config = parseMaestroConfig({ app, groups: [{ id: "cart", files: ["**/*.spec.ts"], flows: "flows" }] }, root);
  const { runner, calls } = fakeRunner((invocation) => {
    if (invocation.command === "build-app") {
      mkdirSync(path.join(root, "app", "build", "Example.app"), { recursive: true });
    }
    if (invocation.command === "codesign") {
      writeFileSync(invocation.args[2] ?? "", "<plist/>");
    }
    return invocation.command === "xcodebuild" ? { stdout: "Xcode 26.0\n" } : {};
  });
  const log = (): void => {};
  const first = await ensureNativeBuild({ config, runner, log });
  assert.equal(existsSync(first.app), true);
  assert.equal(existsSync(first.entitlements), true);
  assert.deepEqual(calls.map((call) => call.command), ["xcodebuild", "build-app", "codesign"]);
  const again = await ensureNativeBuild({ config, runner, log });
  assert.equal(again.directory, first.directory);
  assert.equal(calls.filter((call) => call.command === "build-app").length, 1);

  const cache = path.dirname(first.directory);
  for (const [index, name] of ["a".repeat(24), "b".repeat(24)].entries()) {
    mkdirSync(path.join(cache, name));
    const time = new Date(Date.now() - (index + 1) * 60_000);
    utimesSync(path.join(cache, name), time, time);
  }
  await pruneNativeBuilds(cache, 2, first.key);
  assert.deepEqual(readdirSync(cache).sort(), ["a".repeat(24), first.key].sort());
});
