// The project's configuration of the Maestro runner: the app and how its
// simulator build is made and cached, the bundle exported per environment,
// the simulator, and the journey groups with their environments. Everything
// project-specific belongs here, never in the package.
import {
  type BatchConfig,
  type BatchConfigSpec,
  type BatchGroup,
  findConfigFile,
  isRecord,
  loadBatchConfig,
  onlyFields,
  parseBatchConfig,
  readCommand,
  readRelativePath,
  readVariables,
} from "@jensvansteen/stele-adapter-kit";

export interface BundleSettings {
  /** Exports the JavaScript bundle into `{app}`, from the app's folder. */
  command: string[];
  /** Values the bundle must inline, such as the environment's API address; each must appear in `check`. */
  values: Record<string, string>;
  env: Record<string, string>;
  /** The file inside the app that must carry every value; `main.jsbundle` by default. */
  check: string;
}

export interface AppSettings {
  /** The bundle identifier. */
  id: string;
  /** The app's folder, relative to the configuration. */
  root: string;
  /** Commands, run from the app's folder, that build the simulator app. */
  build: string[][];
  buildEnv: Record<string, string>;
  /** The built `.app`, relative to the app's folder. */
  product: string;
  /** Files and folders, relative to the app's folder, whose content decides the native build. */
  nativeInputs: string[];
  /** The app's block of a pnpm lockfile, when its dependencies decide the build. */
  lockfile?: { path: string; importer: string };
  /** Commands whose output also decides the build, such as `xcodebuild -version`. */
  versionCommands: string[][];
  /** Changes the build key when the recipe changes in a way the inputs do not show. */
  recipe: string;
  /** Where builds are cached, relative to the configuration. */
  cache: string;
  bundle?: BundleSettings;
  /** A command retried until it succeeds before the first flow, such as a check that the environment's API answers. */
  ready?: { command: string[]; timeoutSeconds: number };
}

export interface MaestroSettings {
  /**
   * The tools run from several folders (the build cache, each flow's output
   * folder), so they are programs on the PATH or absolute paths.
   */
  maestro: string[];
  simctl: string[];
  codesign: string[];
  simulator: { name: string; lock: string };
  app: AppSettings;
  /** Values every flow reads, with `{appId}` and `{env:NAME}` filled in. */
  flowEnv: Record<string, string>;
}

export interface MaestroGroupSettings {
  /** The folder of the group's flows, relative to the configuration. */
  flows: string;
}

export type MaestroConfig = BatchConfig<MaestroSettings, MaestroGroupSettings>;
export type MaestroGroup = BatchGroup<MaestroGroupSettings>;

export const configFileName = "stele-runner-maestro.json";

function readString(value: unknown, where: string): string {
  if (typeof value !== "string" || value === "") {
    throw new Error(`${where} must be a non-empty string`);
  }
  return value;
}

function readCommands(value: unknown, where: string): string[][] {
  if (!Array.isArray(value)) {
    throw new Error(`${where} must be a list of commands`);
  }
  return value.map((command, index) => readCommand(command, `${where}[${String(index)}]`));
}

function readBundle(value: unknown): BundleSettings {
  if (!isRecord(value)) {
    throw new Error("app.bundle must be an object");
  }
  onlyFields(value, "app.bundle", ["command", "values", "env", "check"]);
  return {
    command: readCommand(value["command"], "app.bundle.command"),
    values: value["values"] === undefined ? {} : readVariables(value["values"], "app.bundle.values"),
    env: value["env"] === undefined ? {} : readVariables(value["env"], "app.bundle.env"),
    check: value["check"] === undefined ? "main.jsbundle" : readRelativePath(value["check"], "app.bundle.check"),
  };
}

function readApp(value: unknown): AppSettings {
  if (!isRecord(value)) {
    throw new Error("app must be an object");
  }
  onlyFields(value, "app", ["id", "root", "build", "buildEnv", "product", "nativeInputs", "lockfile", "versionCommands", "recipe", "cache", "bundle", "ready"]);
  const app: AppSettings = {
    id: readString(value["id"], "app.id"),
    root: readRelativePath(value["root"], "app.root"),
    build: readCommands(value["build"], "app.build"),
    buildEnv: value["buildEnv"] === undefined ? {} : readVariables(value["buildEnv"], "app.buildEnv"),
    product: readRelativePath(value["product"], "app.product"),
    nativeInputs: [],
    versionCommands: value["versionCommands"] === undefined ? [["xcodebuild", "-version"]] : readCommands(value["versionCommands"], "app.versionCommands"),
    recipe: value["recipe"] === undefined ? "1" : readString(value["recipe"], "app.recipe"),
    cache: value["cache"] === undefined ? ".stele/mobile-builds" : readRelativePath(value["cache"], "app.cache"),
  };
  if (app.build.length === 0) {
    throw new Error("app.build must list at least one command");
  }
  const inputs = value["nativeInputs"];
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new Error("app.nativeInputs must list at least one file or folder");
  }
  app.nativeInputs = inputs.map((input, index) => readRelativePath(input, `app.nativeInputs[${String(index)}]`));
  const lockfile = value["lockfile"];
  if (lockfile !== undefined) {
    if (!isRecord(lockfile)) {
      throw new Error("app.lockfile must be an object");
    }
    onlyFields(lockfile, "app.lockfile", ["path", "importer"]);
    app.lockfile = { path: readRelativePath(lockfile["path"], "app.lockfile.path"), importer: readString(lockfile["importer"], "app.lockfile.importer") };
  }
  if (value["bundle"] !== undefined) {
    app.bundle = readBundle(value["bundle"]);
  }
  const ready = value["ready"];
  if (ready !== undefined) {
    if (!isRecord(ready)) {
      throw new Error("app.ready must be an object");
    }
    onlyFields(ready, "app.ready", ["command", "timeoutSeconds"]);
    const timeout = ready["timeoutSeconds"] ?? 600;
    if (typeof timeout !== "number" || !Number.isInteger(timeout) || timeout <= 0) {
      throw new Error("app.ready.timeoutSeconds must be a positive integer");
    }
    app.ready = { command: readCommand(ready["command"], "app.ready.command"), timeoutSeconds: timeout };
  }
  return app;
}

export const configSpec: BatchConfigSpec<MaestroSettings, MaestroGroupSettings> = {
  defaultTimeoutSeconds: 3600,
  toolFields: ["maestro", "simctl", "codesign", "simulator", "app", "flowEnv"],
  readTool: (value) => {
    const simulator = value["simulator"] ?? {};
    if (!isRecord(simulator)) {
      throw new Error("simulator must be an object");
    }
    onlyFields(simulator, "simulator", ["name", "lock"]);
    return {
      maestro: value["maestro"] === undefined ? ["maestro"] : readCommand(value["maestro"], "maestro"),
      simctl: value["simctl"] === undefined ? ["xcrun", "simctl"] : readCommand(value["simctl"], "simctl"),
      codesign: value["codesign"] === undefined ? ["codesign"] : readCommand(value["codesign"], "codesign"),
      simulator: {
        name: simulator["name"] === undefined ? "iPhone 17" : readString(simulator["name"], "simulator.name"),
        lock: simulator["lock"] === undefined ? ".stele/locks/ios-simulator" : readRelativePath(simulator["lock"], "simulator.lock"),
      },
      app: readApp(value["app"]),
      flowEnv: value["flowEnv"] === undefined ? { APP_ID: "{appId}" } : readVariables(value["flowEnv"], "flowEnv"),
    };
  },
  groupToolFields: ["flows"],
  readGroupTool: (value, where) => ({ flows: readRelativePath(value["flows"], `${where}.flows`) }),
};

/**
 * Reads a Maestro runner configuration strictly; every problem names its field.
 */
export function parseMaestroConfig(value: unknown, directory: string): MaestroConfig {
  return parseBatchConfig(value, directory, configSpec);
}

export function loadMaestroConfig(file: string): MaestroConfig {
  return loadBatchConfig(file, configSpec);
}

export function findMaestroConfig(start: string, exists: (file: string) => boolean): string {
  return findConfigFile(configFileName, start, exists);
}

/** Fills `{env:NAME}` from the environment, refusing a variable that is not set. */
export function fillEnvironment(value: string, environment: Readonly<Record<string, string | undefined>>): string {
  return value.replace(/\{env:([A-Z][A-Z0-9_]*)\}/g, (_, name: string) => {
    const found = environment[name];
    if (found === undefined || found === "") {
      throw new Error(`${name} is not set; the runner configuration needs it`);
    }
    return found;
  });
}
