// The project's configuration of the runner: which journey files form which
// group, how Playwright runs them, and the disposable environment a group
// runs in. Project-specific setup, such as a stack's bootstrap and seeds,
// belongs here, never in the package.
import { readFileSync } from "node:fs";
import path from "node:path";

export interface GroupEnvironment {
  /** A command the Playwright command is appended to, which starts the environment, runs its caller, and removes it. */
  wrap?: string[];
  /** A command that starts the environment; it may write `{runDir}/environment.json` with variables for Playwright. */
  setup?: string[];
  /** A command that removes the environment; skipped for a failed run when retention keeps it. */
  teardown?: string[];
}

export interface Group {
  id: string;
  /** Globs of the group's journey files, relative to the configuration's folder. */
  files: string[];
  /** The Playwright configuration file, relative to the configuration's folder. */
  playwrightConfig?: string;
  /** The folder Playwright runs from, relative to the configuration's folder; `.` by default. */
  cwd: string;
  env: Record<string, string>;
  environment: GroupEnvironment;
  timeoutSeconds: number;
}

export interface RunnerConfig {
  /** The configuration file's folder, to which every path is relative. */
  directory: string;
  /** Where each run's evidence goes, as `<artifacts>/<run id>/<group>/`. */
  artifacts: string;
  /** The Playwright command without arguments. */
  playwright: string[];
  /** The variable that keeps a failed run's environment when it is 1 or true. */
  retainVariable: string;
  groups: Group[];
}

export const configFileName = "stele-runner-playwright.json";

const groupId = /^[a-z0-9][a-z0-9_-]*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function only(value: Record<string, unknown>, where: string, allowed: string[]): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new Error(`${where}: ${key} is not a field of the runner configuration`);
    }
  }
}

function command(value: unknown, where: string): string[] {
  if (!Array.isArray(value) || value.length === 0 || !value.every((part) => typeof part === "string" && part !== "")) {
    throw new Error(`${where} must be a non-empty list of arguments`);
  }
  return value as string[];
}

function relative(value: unknown, where: string): string {
  if (typeof value !== "string" || value === "" || path.isAbsolute(value)) {
    throw new Error(`${where} must be a path relative to the configuration`);
  }
  return value;
}

function readGroup(value: unknown, index: number, seen: Set<string>): Group {
  const where = `groups[${String(index)}]`;
  if (!isRecord(value)) {
    throw new Error(`${where} must be an object`);
  }
  only(value, where, ["id", "files", "playwrightConfig", "cwd", "env", "environment", "timeoutSeconds"]);
  const { id, files, playwrightConfig, cwd, env, environment, timeoutSeconds } = value;
  if (typeof id !== "string" || !groupId.test(id) || seen.has(id)) {
    throw new Error(`${where}.id must be a new lowercase group id`);
  }
  seen.add(id);
  if (!Array.isArray(files) || files.length === 0 || !files.every((file) => typeof file === "string" && file !== "")) {
    throw new Error(`${where}.files must list at least one glob`);
  }
  const group: Group = {
    id,
    files: files as string[],
    cwd: cwd === undefined ? "." : relative(cwd, `${where}.cwd`),
    env: {},
    environment: {},
    timeoutSeconds: 1800,
  };
  if (playwrightConfig !== undefined) {
    group.playwrightConfig = relative(playwrightConfig, `${where}.playwrightConfig`);
  }
  if (env !== undefined) {
    if (!isRecord(env) || !Object.values(env).every((entry) => typeof entry === "string")) {
      throw new Error(`${where}.env must map names to strings`);
    }
    group.env = env as Record<string, string>;
  }
  if (environment !== undefined) {
    if (!isRecord(environment)) {
      throw new Error(`${where}.environment must be an object`);
    }
    only(environment, `${where}.environment`, ["wrap", "setup", "teardown"]);
    for (const name of ["wrap", "setup", "teardown"] as const) {
      if (environment[name] !== undefined) {
        group.environment[name] = command(environment[name], `${where}.environment.${name}`);
      }
    }
    if (group.environment.wrap !== undefined && (group.environment.setup !== undefined || group.environment.teardown !== undefined)) {
      throw new Error(`${where}.environment takes either wrap or setup and teardown`);
    }
  }
  if (timeoutSeconds !== undefined) {
    if (typeof timeoutSeconds !== "number" || !Number.isInteger(timeoutSeconds) || timeoutSeconds <= 0) {
      throw new Error(`${where}.timeoutSeconds must be a positive integer`);
    }
    group.timeoutSeconds = timeoutSeconds;
  }
  return group;
}

/**
 * Reads a runner configuration strictly; every problem names its field.
 *
 * @implements req.runnerplaywright.ff6a52597297
 */
export function parseRunnerConfig(value: unknown, directory: string): RunnerConfig {
  if (!isRecord(value)) {
    throw new Error("the runner configuration must be an object");
  }
  only(value, "configuration", ["artifacts", "playwright", "retainVariable", "groups"]);
  const { artifacts, playwright, retainVariable, groups } = value;
  if (!Array.isArray(groups) || groups.length === 0) {
    throw new Error("groups must list at least one group");
  }
  if (retainVariable !== undefined && (typeof retainVariable !== "string" || !/^[A-Z][A-Z0-9_]*$/.test(retainVariable))) {
    throw new Error("retainVariable must be an environment variable name");
  }
  const seen = new Set<string>();
  return {
    directory,
    artifacts: artifacts === undefined ? "artifacts/e2e" : relative(artifacts, "artifacts"),
    playwright: playwright === undefined ? ["npx", "playwright", "test"] : command(playwright, "playwright"),
    retainVariable: typeof retainVariable === "string" ? retainVariable : "STELE_RUNNER_RETAIN",
    groups: groups.map((group, index) => readGroup(group, index, seen)),
  };
}

/** Reads the configuration file. */
export function loadRunnerConfig(file: string): RunnerConfig {
  const absolute = path.resolve(file);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(absolute, "utf8"));
  } catch (error) {
    throw new Error(`cannot read the runner configuration ${absolute}: ${(error as Error).message}`);
  }
  return parseRunnerConfig(value, path.dirname(absolute));
}

/** Finds the configuration file from a folder upwards. */
export function findRunnerConfig(start: string, exists: (file: string) => boolean): string {
  for (let directory = path.resolve(start); ; directory = path.dirname(directory)) {
    const candidate = path.join(directory, configFileName);
    if (exists(candidate)) {
      return candidate;
    }
    if (path.dirname(directory) === directory) {
      throw new Error(`no ${configFileName} from ${start} upwards; pass --config <file>`);
    }
  }
}
