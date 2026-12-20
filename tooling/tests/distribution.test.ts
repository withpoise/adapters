import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gitEnvironment } from "../pin.ts";
import { bindingProblems, consumerNpmrc, packageName, readManifests, registry } from "../release.ts";

const repository = path.resolve(import.meta.dirname, "..", "..");

interface Manifest {
  name: string;
  private?: boolean;
  bin?: Record<string, string>;
  publishConfig?: { registry?: string; bin?: Record<string, string> };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

function manifest(directory: string): Manifest {
  return JSON.parse(readFileSync(path.join(repository, directory, "package.json"), "utf8")) as Manifest;
}

/** The commands each package had before the move to the scope. */
const commands: Record<string, string[]> = {
  "packages/adapter-kit": [],
  "packages/runner-maestro": ["stele-runner-maestro"],
  "packages/runner-playwright": ["stele-runner-playwright"],
  "packages/ui-figma": ["stele-ui-figma"],
  "packages/ui-paper": ["stele-ui-paper"],
  "packages/web-capture": [],
};

// @verifies scn.packagedistribution.3070067b8f45.unit
test("every public package is scoped, bound to GitHub Packages, and keeps its command names", () => {
  const manifests = readManifests(repository);
  const published = manifests.filter((candidate) => !candidate.private);
  assert.deepEqual(published.map((candidate) => candidate.directory), Object.keys(commands));
  assert.deepEqual(bindingProblems(manifests), []);

  for (const { directory } of published) {
    const read = manifest(directory);
    assert.equal(read.name, packageName(directory));
    assert.equal(read.publishConfig?.registry, registry);
    assert.deepEqual(Object.keys(read.bin ?? {}), commands[directory], `${directory} keeps its commands`);
    assert.deepEqual(Object.keys(read.publishConfig?.bin ?? {}), commands[directory], `${directory} publishes its commands`);
    for (const dependencies of [read.dependencies, read.devDependencies, read.peerDependencies]) {
      for (const [name, range] of Object.entries(dependencies ?? {})) {
        if (range.startsWith("workspace:")) {
          assert.match(name, /^@jensvansteen\/stele-[a-z-]+$/u, `${directory} depends on ${name}`);
        }
      }
    }
  }
  assert.equal(manifest("tooling").name, "@jensvansteen/stele-adapters-tooling");

  // The check refuses what it is there to refuse.
  const kit = published[0];
  assert.ok(kit);
  assert.deepEqual(
    bindingProblems([{ ...kit, name: "@stele/adapter-kit", registry: "https://registry.npmjs.org/", repository: { url: "x" } }]),
    [
      "packages/adapter-kit is named @stele/adapter-kit; it must be @jensvansteen/stele-adapter-kit",
      "packages/adapter-kit publishes to https://registry.npmjs.org/; it must publish to https://npm.pkg.github.com",
      "packages/adapter-kit must name git+https://github.com/withpoise/stele-adapters.git and its directory as its repository",
    ],
  );
  assert.deepEqual(bindingProblems([{ ...kit, name: "sandbox", private: true }]), []);

  // Nothing still names the former scope, apart from the plans of earlier
  // changes and these tests, which name it only to show it refused.
  const tracked = spawnSync("git", ["grep", "-l", "@stele/", "--", ".", ":!openspec/changes/", ":!tooling/tests/"], {
    cwd: repository,
    env: gitEnvironment(process.env),
    encoding: "utf8",
  });
  assert.equal(tracked.stdout, "", `files naming @stele/:\n${tracked.stdout}`);
  assert.equal(tracked.status, 1, tracked.stderr);
});

/** The README's Install section and its `.npmrc` snippet. */
function installSection(): { text: string; npmrc: string } {
  const readme = readFileSync(path.join(repository, "README.md"), "utf8");
  const text = /^## Install\n([\s\S]*?)(?=^## )/mu.exec(readme)?.[1];
  assert.ok(text, "the README has an Install section");
  const npmrc = /```ini\n([\s\S]*?)```/u.exec(text)?.[1];
  assert.ok(npmrc, "the Install section shows an .npmrc");
  return { text, npmrc };
}

// @verifies scn.packagedistribution.e238eca0ddd2.integration
test("the documented .npmrc resolves @jensvansteen to GitHub Packages with the token from NODE_AUTH_TOKEN", async () => {
  const { text, npmrc } = installSection();
  const directory = mkdtempSync(path.join(tmpdir(), "stele-adapters-npmrc-"));
  try {
    const userconfig = path.join(directory, "user.npmrc");
    writeFileSync(userconfig, npmrc);
    // Only the documented file configures pnpm here, not the test runner's own npm settings.
    const environment = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !/^(npm|pnpm)_config_/iu.test(name)),
    );
    const config = (key: string): string => {
      const result = spawnSync("pnpm", ["config", "get", key], {
        cwd: directory,
        env: { ...environment, NPM_CONFIG_USERCONFIG: userconfig, NODE_AUTH_TOKEN: "token-from-the-environment" },
        encoding: "utf8",
      });
      assert.equal(result.status, 0, result.stderr);
      return result.stdout.trim();
    };
    assert.equal(config("@jensvansteen:registry").replace(/\/$/u, ""), registry);
    // pnpm protects auth settings from reads. Exercise the same config against
    // a local registry with a synthetic value, without printing any credential.
    assert.equal(npmrc, consumerNpmrc());
    let authenticated = false;
    const server = createServer((request, response) => {
      authenticated = request.headers.authorization === "Bearer token-from-the-environment";
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({
        name: "@jensvansteen/fixture",
        "dist-tags": { latest: "1.0.0" },
        time: { "1.0.0": "2021-01-01T00:00:00Z" },
        versions: { "1.0.0": { name: "@jensvansteen/fixture", version: "1.0.0", dist: { tarball: "http://127.0.0.1/fixture.tgz" } } },
      }));
    });
    try {
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const local = `http://127.0.0.1:${address.port}`;
      const fixture = npmrc.replaceAll(new URL(registry).host, new URL(local).host).replace("https:", "http:");
      assert.ok(!fixture.includes("github.com"));
      writeFileSync(userconfig, fixture);
      await promisify(execFile)("pnpm", ["view", "@jensvansteen/fixture", "version", "--registry", local], {
        cwd: directory,
        env: {
          ...environment, NPM_CONFIG_USERCONFIG: userconfig, NODE_AUTH_TOKEN: "token-from-the-environment",
          NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1", NPM_CONFIG_FETCH_RETRIES: "0",
        },
        timeout: 20000,
      });
      assert.ok(authenticated, "The fixture request must use the documented variable");
    } finally {
      server.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  // The file names the variable, never a token.
  assert.deepEqual(
    npmrc.trim().split("\n"),
    ["@jensvansteen:registry=https://npm.pkg.github.com", "//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}"],
  );
  assert.match(text, /classic personal access token with the `read:packages` scope/u);
  assert.match(text, /`permissions: packages: read`/u);
  assert.match(text, /`NODE_AUTH_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}`/u);
});
