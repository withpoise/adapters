// Checks a release tag against the public packages and prints the dist-tag
// they publish under. The release workflow runs it before publishing:
//
//   node tooling/release.ts --tag v0.2.0-rc.1   prints next
//   node tooling/release.ts --tag v0.2.0        prints latest
//   node tooling/release.ts --check-private     after publishing: fails unless every
//                                               public package is private on GitHub
//
// Every public package moves in lockstep with the tag, so one tag is one release,
// and each must be named and bound for GitHub Packages.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export interface PackageManifest {
  /** The package's directory, relative to the repository. */
  directory: string;
  name: string;
  version: string;
  private: boolean;
  /** `publishConfig.registry`, if any. */
  registry?: string;
  repository?: { url?: string; directory?: string };
}

/** The only registry the packages publish to. */
export const registry = "https://npm.pkg.github.com";
const repositoryUrl = "git+https://github.com/jensvansteen/stele-adapters.git";

/**
 * The `.npmrc` a consumer adds to install the packages, as the README shows it:
 * the scope's registry, and a token read from `NODE_AUTH_TOKEN`, never written.
 *
 * @implements req.packagedistribution.6cc1a2f1dd73 The consumer's .npmrc
 */
export function consumerNpmrc(): string {
  const host = registry.replace(/^https:/u, "");
  return `@jensvansteen:registry=${registry}\n${host}/:_authToken=\${NODE_AUTH_TOKEN}\n`;
}

/** The name a public package under `packages/<directory>` carries. */
export function packageName(directory: string): string {
  return `@jensvansteen/stele-${path.posix.basename(directory)}`;
}

/**
 * Why public packages are not named and bound for GitHub Packages, one problem
 * per entry; empty when every one is.
 *
 * @implements req.packagedistribution.f8d91f9112d0 Every public package is scoped and bound to GitHub Packages
 */
export function bindingProblems(manifests: PackageManifest[]): string[] {
  const problems: string[] = [];
  for (const manifest of manifests.filter((candidate) => !candidate.private)) {
    if (manifest.name !== packageName(manifest.directory)) {
      problems.push(`${manifest.directory} is named ${manifest.name}; it must be ${packageName(manifest.directory)}`);
    }
    if (manifest.registry !== registry) {
      problems.push(`${manifest.directory} publishes to ${manifest.registry ?? "the default registry"}; it must publish to ${registry}`);
    }
    if (manifest.repository?.url !== repositoryUrl || manifest.repository.directory !== manifest.directory) {
      problems.push(`${manifest.directory} must name ${repositoryUrl} and its directory as its repository`);
    }
  }
  return problems;
}

/** Every package under `packages/` of a repository, private or not. */
export function readManifests(repository: string): PackageManifest[] {
  const packages = path.join(repository, "packages");
  return readdirSync(packages, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const directory = path.posix.join("packages", entry.name);
      const manifest = JSON.parse(readFileSync(path.join(packages, entry.name, "package.json"), "utf8")) as {
        name?: unknown;
        version?: unknown;
        private?: unknown;
        publishConfig?: { registry?: string };
        repository?: { url?: string; directory?: string };
      };
      const read: PackageManifest = {
        directory,
        name: String(manifest.name),
        version: String(manifest.version),
        private: manifest.private === true,
      };
      if (manifest.publishConfig?.registry !== undefined) {
        read.registry = manifest.publishConfig.registry;
      }
      if (manifest.repository !== undefined) {
        read.repository = manifest.repository;
      }
      return read;
    })
    .sort((a, b) => a.directory.localeCompare(b.directory));
}

const versionTag = /^v(\d+\.\d+\.\d+(?:-([0-9A-Za-z.-]+))?)$/u;

/**
 * The dist-tag a release tag publishes under: `next` for a prerelease,
 * `latest` otherwise. Throws, naming the tag or every package whose version
 * differs, before anything is published.
 *
 * @implements req.packagedistribution.af0880a1ca57 Check the tag and choose the dist-tag
 */
export function releaseChannel(tag: string, manifests: PackageManifest[]): "next" | "latest" {
  const match = versionTag.exec(tag);
  if (match === null) {
    throw new Error(`${tag} is not a release tag; a release tag is v and an exact version, such as v0.2.0 or v0.2.0-rc.1`);
  }
  const version = match[1] ?? "";
  const published = manifests.filter((manifest) => !manifest.private);
  if (published.length === 0) {
    throw new Error("there is no public package to release");
  }
  const differing = published.filter((manifest) => manifest.version !== version);
  if (differing.length > 0) {
    const list = differing.map((manifest) => `${manifest.name} (${manifest.directory}) is at ${manifest.version}`).join("; ");
    throw new Error(`${tag} releases ${version}, but ${list}`);
  }
  return match[2] === undefined ? "latest" : "next";
}

/** The owner of the packages on GitHub Packages, the scope without its `@`. */
const owner = "jensvansteen";

/**
 * The REST paths that may name a package on GitHub Packages: npm packages
 * are listed under their name without the owner's scope, and the scoped name,
 * URL-encoded, is tried second.
 */
export function packagePaths(name: string): string[] {
  const unscoped = name.replace(/^@[^/]+\//u, "");
  return [...new Set([unscoped, name])].map((candidate) => `/users/${owner}/packages/npm/${encodeURIComponent(candidate)}`);
}

/**
 * Reads each public package's visibility with `gh api` (authenticated by
 * `GH_TOKEN`) and says why the release must fail: a package that is not
 * private, or one whose visibility cannot be read. Empty when every one is private.
 *
 * @implements req.packagedistribution.af0880a1ca57 Refuse a release whose packages are not private
 */
export function visibilityProblems(manifests: PackageManifest[], environment: NodeJS.ProcessEnv = process.env): string[] {
  const problems: string[] = [];
  for (const manifest of manifests.filter((candidate) => !candidate.private)) {
    let visibility: string | undefined;
    for (const candidate of packagePaths(manifest.name)) {
      const result = spawnSync("gh", ["api", candidate, "--jq", ".visibility"], { env: environment, encoding: "utf8" });
      if (result.status === 0) {
        visibility = result.stdout.trim();
        break;
      }
    }
    if (visibility === undefined) {
      problems.push(`${manifest.name}: its visibility on GitHub Packages could not be read`);
    } else if (visibility !== "private") {
      problems.push(`${manifest.name} is ${visibility === "" ? "of unknown visibility" : visibility}, not private`);
    }
  }
  return problems;
}

if (import.meta.main) {
  const index = process.argv.indexOf("--tag");
  const tag = index === -1 ? undefined : process.argv[index + 1];
  try {
    const manifests = readManifests(path.resolve(import.meta.dirname, ".."));
    if (process.argv.includes("--check-private")) {
      const problems = visibilityProblems(manifests);
      if (problems.length > 0) {
        throw new Error(`every package must be private: ${problems.join("; ")}`);
      }
      console.log(`every public package is private on GitHub Packages`);
    } else {
      if (tag === undefined) {
        throw new Error("usage: node tooling/release.ts --tag v<version> | --check-private");
      }
      const problems = bindingProblems(manifests);
      if (problems.length > 0) {
        throw new Error(problems.join("; "));
      }
      console.log(releaseChannel(tag, manifests));
    }
  } catch (error) {
    console.error(`stele-adapters: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
