// The pinned Stele artifact: which core release or commit this repository
// proves its adapters against. The runner and UI adapter contracts and their
// canonical fixtures come from that artifact, never from Stele's sources.

export interface ReleasePin {
  tag: string;
  asset: string;
  sha256: string;
}

export interface SteleArtifactPin {
  package: string;
  version: string;
  repository: string;
  sourceCommit: string;
  release: ReleasePin | null;
}

export interface InstallReceipt {
  version: string;
  sourceCommit: string;
  installedFrom: "checkout" | "source" | "package" | "release";
  packageSha256: string;
}

const fields = ["package", "version", "repository", "sourceCommit", "release"];

/** Core's package: its name until 0.1.0-rc.15, and its name on GitHub Packages after. */
export const corePackages = ["stele-spec", "@jensvansteen/stele-spec"] as const;

/**
 * Reads and checks a pin; every problem is an error that names the field.
 *
 * @implements req.adapterkit.8ae040974f9a Read the pin
 * @implements req.packagedistribution.4b2a15719c6c Accept core under its current or renamed package
 */
export function parsePin(value: unknown): SteleArtifactPin {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("stele-artifact.json must be an object");
  }
  const pin = value as Record<string, unknown>;
  for (const key of Object.keys(pin)) {
    if (!fields.includes(key)) {
      throw new Error(`stele-artifact.json: ${key} is not a field of the pin`);
    }
  }
  const name = pin["package"];
  if (typeof name !== "string" || !(corePackages as readonly string[]).includes(name)) {
    throw new Error(`stele-artifact.json: package must be ${corePackages.join(" or ")}`);
  }
  const version = pin["version"];
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(version)) {
    throw new Error("stele-artifact.json: version must be an exact version");
  }
  const repository = pin["repository"];
  if (typeof repository !== "string" || !/^[\w.-]+\/[\w.-]+$/u.test(repository)) {
    throw new Error("stele-artifact.json: repository must be owner/name");
  }
  const sourceCommit = pin["sourceCommit"];
  if (typeof sourceCommit !== "string" || !/^[a-f0-9]{40}$/u.test(sourceCommit)) {
    throw new Error("stele-artifact.json: sourceCommit must be a full commit hash");
  }
  return { package: name, version, repository, sourceCommit, release: parseRelease(pin["release"]) };
}

function parseRelease(value: unknown): ReleasePin | null {
  if (value === null) {
    return null;
  }
  if (typeof value !== "object" || Array.isArray(value) || value === undefined) {
    throw new Error("stele-artifact.json: release must be null or an object");
  }
  const { tag, asset, sha256, ...rest } = value as Record<string, unknown>;
  if (Object.keys(rest).length > 0) {
    throw new Error(`stele-artifact.json: release.${Object.keys(rest)[0] ?? ""} is not a field of the pin`);
  }
  if (typeof tag !== "string" || tag === "") {
    throw new Error("stele-artifact.json: release.tag must be a tag");
  }
  if (typeof asset !== "string" || !asset.endsWith(".tgz")) {
    throw new Error("stele-artifact.json: release.asset must be a tarball");
  }
  if (typeof sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(sha256)) {
    throw new Error("stele-artifact.json: release.sha256 must be a SHA-256");
  }
  return { tag, asset, sha256 };
}

/**
 * Why a local Stele checkout cannot stand for the pin, or undefined when it can.
 *
 * @implements req.adapterkit.8ae040974f9a Refuse another commit
 */
export function checkoutProblem(pin: SteleArtifactPin, commit: string, trackedChanges: string): string | undefined {
  if (commit !== pin.sourceCommit) {
    return `the Stele checkout is at ${commit}; the pin needs ${pin.sourceCommit}`;
  }
  if (trackedChanges !== "") {
    return "the Stele checkout has tracked changes; commit or restore them first";
  }
  return undefined;
}

/**
 * Why a downloaded release does not match the pin, or undefined when it does.
 */
export function releaseProblem(pin: SteleArtifactPin, sha256: string): string | undefined {
  if (pin.release === null) {
    return "the pin names no release; install from --checkout or --source";
  }
  if (sha256 !== pin.release.sha256) {
    return `the release asset's SHA-256 is ${sha256}; the pin needs ${pin.release.sha256}`;
  }
  return undefined;
}

/**
 * Why an installed Stele does not match the pin, or undefined when it does.
 *
 * @implements req.packagedistribution.4b2a15719c6c Report under the pinned name
 */
export function installedProblem(pin: SteleArtifactPin, version: string, receipt: InstallReceipt): string | undefined {
  if (version !== pin.version || receipt.version !== pin.version) {
    return `installed ${pin.package} ${version}; the pin needs ${pin.version}`;
  }
  if (receipt.sourceCommit !== pin.sourceCommit) {
    return `installed Stele is from ${receipt.sourceCommit}; the pin needs ${pin.sourceCommit}`;
  }
  if (receipt.installedFrom === "release" && receipt.packageSha256 !== pin.release?.sha256) {
    return "installed Stele is not the pinned release asset";
  }
  return undefined;
}

/**
 * The environment of a Git command, without the GIT_ variables a Git hook
 * exports (jensvansteen/stele#53).
 */
export function gitEnvironment(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(environment).filter(([name]) => !name.startsWith("GIT_")));
}
