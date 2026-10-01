// Installs the Stele artifact that stele-artifact.json pins into .stele/, or
// checks the installed one with --check.
//
//   node tooling/install-stele.ts --checkout ../stele   pack a local checkout at the pinned commit
//   node tooling/install-stele.ts --source              clone the pinned commit and pack it (needs gh)
//   node tooling/install-stele.ts --package <tgz>       install an already packed artifact
//   node tooling/install-stele.ts --release             download the pinned release asset (needs gh)
//   node tooling/install-stele.ts --check               check .stele/ against the pin
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  checkoutProblem,
  gitEnvironment,
  type InstallReceipt,
  installedProblem,
  parsePin,
  releaseProblem,
  type SteleArtifactPin,
} from "./pin.ts";

const root = path.resolve(import.meta.dirname, "..");
const installRoot = path.join(root, ".stele");
const receiptPath = path.join(installRoot, "receipt.json");

function run(command: string, args: string[], cwd: string, environment = process.env): string {
  const result = spawnSync(command, args, { cwd, env: environment, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  if (result.error !== undefined) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} exited with code ${String(result.status)}`);
  }
  return result.stdout.trim();
}

function git(args: string[], cwd: string): string {
  return run("git", args, cwd, gitEnvironment(process.env));
}

function sha256(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function option(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

/** Packs a Stele checkout at the pinned commit and returns the tarball. */
function packCheckout(pin: SteleArtifactPin, checkout: string, directory: string): string {
  const problem = checkoutProblem(
    pin,
    git(["rev-parse", "HEAD"], checkout),
    git(["status", "--porcelain", "--untracked-files=no"], checkout),
  );
  if (problem !== undefined) {
    throw new Error(problem);
  }
  run("npm", ["pack", "--pack-destination", directory, "--silent"], checkout);
  const tarball = readdirSync(directory).find((name) => name.endsWith(".tgz"));
  if (tarball === undefined) {
    throw new Error("npm pack wrote no tarball");
  }
  return path.join(directory, tarball);
}

function acquire(pin: SteleArtifactPin, directory: string): { tarball: string; from: InstallReceipt["installedFrom"] } {
  const sources = ["--checkout", "--source", "--package", "--release"].filter((name) => process.argv.includes(name));
  if (sources.length !== 1) {
    throw new Error("choose exactly one of --checkout <stele>, --source, --package <tgz>, and --release");
  }
  switch (sources[0]) {
    case "--checkout":
      return { tarball: packCheckout(pin, path.resolve(option("--checkout") ?? ""), directory), from: "checkout" };
    case "--source": {
      const checkout = path.join(directory, "stele");
      run("gh", ["repo", "clone", pin.repository, checkout, "--", "--quiet", "--no-checkout"], directory, gitEnvironment(process.env));
      git(["checkout", "--quiet", pin.sourceCommit], checkout);
      run("npm", ["ci", "--no-audit", "--no-fund"], checkout);
      const packed = path.join(directory, "packed");
      mkdirSync(packed);
      return { tarball: packCheckout(pin, checkout, packed), from: "source" };
    }
    case "--package":
      return { tarball: path.resolve(option("--package") ?? ""), from: "package" };
    default: {
      if (pin.release === null) {
        throw new Error(releaseProblem(pin, "") ?? "the pin names no release");
      }
      run("gh", ["release", "download", pin.release.tag, "--repo", pin.repository, "--pattern", pin.release.asset, "--dir", directory], directory);
      const tarball = path.join(directory, pin.release.asset);
      const problem = releaseProblem(pin, sha256(tarball));
      if (problem !== undefined) {
        throw new Error(problem);
      }
      return { tarball, from: "release" };
    }
  }
}

function check(pin: SteleArtifactPin): void {
  const installed = JSON.parse(readFileSync(path.join(installRoot, "node_modules", pin.package, "package.json"), "utf8")) as { version: string };
  const receipt = JSON.parse(readFileSync(receiptPath, "utf8")) as InstallReceipt;
  const problem = installedProblem(pin, installed.version, receipt);
  if (problem !== undefined) {
    throw new Error(`${problem}; reinstall with node tooling/install-stele.ts`);
  }
}

const pin = parsePin(JSON.parse(readFileSync(path.join(root, "stele-artifact.json"), "utf8")));
try {
  if (process.argv.includes("--check")) {
    check(pin);
    console.log(`✓ .stele/ holds ${pin.package} ${pin.version} from ${pin.sourceCommit.slice(0, 12)}.`);
  } else {
    const temporary = mkdtempSync(path.join(tmpdir(), "stele-adapters-artifact-"));
    try {
      const { tarball, from } = acquire(pin, temporary);
      rmSync(installRoot, { recursive: true, force: true });
      mkdirSync(installRoot);
      writeFileSync(path.join(installRoot, "package.json"), '{ "private": true }\n');
      run("npm", ["install", "--no-save", "--no-package-lock", "--no-audit", "--no-fund", tarball], installRoot);
      const receipt: InstallReceipt = { version: pin.version, sourceCommit: pin.sourceCommit, installedFrom: from, packageSha256: sha256(tarball) };
      writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
      check(pin);
      console.log(`✓ installed ${pin.package} ${pin.version} from ${from} into .stele/.`);
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
  }
} catch (error) {
  console.error(`stele-adapters: ${(error as Error).message}`);
  process.exitCode = 1;
}
