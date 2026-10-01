// The app's simulator build, cached on its native inputs. A Release build for
// the iOS simulator takes many minutes, but only native inputs change it: the
// app's native configuration and plugins, its dependencies as the lockfile
// resolves them, patches, and the Xcode that compiles it. The JavaScript is
// not one of them, since every run exports the bundle for its own
// environment, so the build is made once per key and reused.
//
// The build is signed ad hoc so keychain-backed storage works; its
// entitlements are kept beside it, because exporting the bundle breaks the
// signature and the app is signed again with them.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { type ProcessRunner, runRequired } from "@jensvansteen/stele-adapter-kit";
import type { MaestroConfig } from "./config.ts";

export interface NativeBuild {
  key: string;
  directory: string;
  app: string;
  entitlements: string;
}

export interface NativeInput {
  name: string;
  content: string;
}

/** A digest of the named inputs, independent of the order they were read in. */
export function nativeBuildKey(inputs: readonly NativeInput[]): string {
  const hash = createHash("sha256");
  for (const input of [...inputs].sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))) {
    hash.update(input.name);
    hash.update("\0");
    hash.update(input.content);
    hash.update("\0");
  }
  return hash.digest("hex").slice(0, 24);
}

/**
 * The app's block of `pnpm-lock.yaml` `importers:`: the versions its
 * dependencies resolve to, so a change elsewhere in a monorepo's lockfile does
 * not rebuild the app.
 */
export function lockfileImporterBlock(lockfile: string, importer: string): string {
  const lines = lockfile.split("\n");
  const start = lines.indexOf(`  ${importer}:`);
  if (start < 0) {
    throw new Error(`the lockfile has no importer ${importer}`);
  }
  let end = start + 1;
  while (end < lines.length && (lines[end] === "" || /^ {3,}/.test(lines[end] ?? ""))) {
    end += 1;
  }
  return lines.slice(start, end).join("\n");
}

async function filesUnder(file: string, name: string): Promise<NativeInput[]> {
  const entry = await stat(file);
  if (!entry.isDirectory()) {
    return [{ name, content: await readFile(file, "utf8") }];
  }
  const inputs: NativeInput[] = [];
  for (const child of (await readdir(file)).sort()) {
    inputs.push(...(await filesUnder(path.join(file, child), `${name}/${child}`)));
  }
  return inputs;
}

/** Reads the inputs that decide the build. */
export async function readNativeInputs(config: MaestroConfig, runner: ProcessRunner): Promise<NativeInput[]> {
  const app = config.tool.app;
  const appRoot = path.join(config.directory, app.root);
  const inputs: NativeInput[] = [{ name: "recipe", content: `${app.recipe}\n${JSON.stringify(app.build)}\n${app.product}` }];
  for (const input of app.nativeInputs) {
    inputs.push(...(await filesUnder(path.join(appRoot, input), input)));
  }
  if (app.lockfile !== undefined) {
    const lockfile = await readFile(path.join(appRoot, app.lockfile.path), "utf8");
    inputs.push({ name: "lockfile", content: lockfileImporterBlock(lockfile, app.lockfile.importer) });
  }
  for (const [index, command] of app.versionCommands.entries()) {
    const [program = "", ...args] = command;
    const result = await runRequired(runner, { command: program, args, cwd: appRoot });
    inputs.push({ name: `version-${String(index)}`, content: result.stdout.trim() });
  }
  return inputs;
}

export function nativeBuildAt(directory: string, product: string): NativeBuild {
  return {
    key: path.basename(directory),
    directory,
    app: path.join(directory, path.basename(product)),
    entitlements: path.join(directory, "entitlements.plist"),
  };
}

/**
 * The cached build for the current native inputs, built first when there is
 * none. Older builds are removed, keeping the newest `keep`.
 *
 * @implements req.runnermaestro.d03fefb92969
 */
export async function ensureNativeBuild(options: {
  config: MaestroConfig;
  runner: ProcessRunner;
  log: (line: string) => void;
  keep?: number;
}): Promise<NativeBuild> {
  const { config, runner, log } = options;
  const app = config.tool.app;
  const key = nativeBuildKey(await readNativeInputs(config, runner));
  const cache = path.join(config.directory, app.cache);
  const build = nativeBuildAt(path.join(cache, key), app.product);
  if (existsSync(build.app) && existsSync(build.entitlements)) {
    log(`native build ${key} is cached`);
    return build;
  }
  const appRoot = path.join(config.directory, app.root);
  log(`native inputs changed: building ${key} (this takes a while once)`);
  for (const command of app.build) {
    const [program = "", ...args] = command;
    await runRequired(runner, { command: program, args, cwd: appRoot, env: { ...process.env, ...app.buildEnv }, timeoutMs: 90 * 60_000, streamOutput: true });
  }
  await rm(build.directory, { recursive: true, force: true });
  await mkdir(build.directory, { recursive: true });
  await cp(path.join(appRoot, app.product), build.app, { recursive: true, verbatimSymlinks: true });
  const [codesign = "codesign", ...codesignArgs] = config.tool.codesign;
  await runRequired(runner, {
    command: codesign,
    args: [...codesignArgs, "-d", "--entitlements", build.entitlements, "--xml", build.app],
    cwd: build.directory,
  });
  await writeFile(path.join(build.directory, "build.json"), `${JSON.stringify({ key, recipe: app.recipe, builtAt: new Date().toISOString() }, null, 2)}\n`);
  await pruneNativeBuilds(cache, options.keep ?? 2, key);
  log(`native build ${key} is ready`);
  return build;
}

/** Removes all but the `keep` newest cached builds, never `current`. */
export async function pruneNativeBuilds(cache: string, keep: number, current: string): Promise<void> {
  const entries = await readdir(cache, { withFileTypes: true }).catch(() => []);
  const builds = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && /^[0-9a-f]{24}$/.test(entry.name))
      .map(async (entry) => ({ name: entry.name, modified: (await stat(path.join(cache, entry.name))).mtimeMs })),
  );
  const stale = builds
    .filter((build) => build.name !== current)
    .sort((left, right) => right.modified - left.modified)
    .slice(Math.max(0, keep - 1));
  for (const build of stale) {
    await rm(path.join(cache, build.name), { recursive: true, force: true });
  }
}
