import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { packageName, readManifests, registry } from "../release.ts";

const repository = path.resolve(import.meta.dirname, "..", "..");

interface PackedManifest {
  name: string;
  version: string;
  bin?: Record<string, string>;
  exports?: unknown;
  publishConfig?: Record<string, unknown>;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

function run(command: string, args: string[], cwd: string): string {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  assert.equal(result.status, 0, `${command} ${args.join(" ")}\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

/** Every relative file an `exports` map points to. */
function targets(exports: unknown): string[] {
  if (typeof exports === "string") {
    return [exports];
  }
  if (typeof exports === "object" && exports !== null) {
    return Object.values(exports).flatMap(targets);
  }
  return [];
}

// @verifies scn.packagedistribution.5364d10b93e4.integration
test("each public package packs with its scoped name, its pinned workspace dependencies, and its built files", { timeout: 300_000 }, () => {
  const published = readManifests(repository).filter((candidate) => !candidate.private);
  const names = new Set(published.map((candidate) => candidate.name));
  const destination = mkdtempSync(path.join(tmpdir(), "stele-adapters-pack-"));
  try {
    for (const candidate of published) {
      const directory = path.join(destination, path.basename(candidate.directory));
      mkdirSync(directory);
      // A real pack, which runs the package's prepack build first.
      run("pnpm", ["pack", "--pack-destination", directory], path.join(repository, candidate.directory));
      const tarballs = readdirSync(directory).filter((name) => name.endsWith(".tgz"));
      assert.equal(tarballs.length, 1, `${candidate.directory} packs one tarball`);
      const tarball = path.join(directory, tarballs[0] ?? "");
      const files = new Set(run("tar", ["-tzf", tarball], directory).split("\n").filter((line) => line !== ""));
      const packed = JSON.parse(run("tar", ["-xOzf", tarball, "package/package.json"], directory)) as PackedManifest;

      assert.equal(packed.name, packageName(candidate.directory));
      assert.equal(packed.version, candidate.version);
      assert.deepEqual(packed.publishConfig, { registry }, `${candidate.directory} keeps only its registry to publish to`);
      for (const [name, range] of Object.entries({ ...packed.dependencies, ...packed.peerDependencies })) {
        assert.doesNotMatch(range, /^workspace:/u, `${candidate.directory} pins ${name}`);
        if (names.has(name)) {
          assert.equal(range, candidate.version, `${candidate.directory} depends on ${name} at the released version`);
        }
        assert.doesNotMatch(name, /^@stele\//u);
      }
      for (const [command, file] of Object.entries(packed.bin ?? {})) {
        assert.match(command, /^stele-[a-z-]+$/u);
        assert.ok(files.has(`package/${path.posix.normalize(file)}`), `${candidate.directory}'s ${command} points to ${file}, which it ships`);
      }
      const exported = targets(packed.exports);
      assert.ok(exported.length > 0, `${candidate.directory} exports something`);
      for (const file of exported) {
        assert.match(file, /^\.\/dist\//u, `${candidate.directory} exports built files`);
        assert.ok(files.has(`package/${path.posix.normalize(file)}`), `${candidate.directory} ships ${file}`);
      }
    }
  } finally {
    rmSync(destination, { recursive: true, force: true });
  }
});
