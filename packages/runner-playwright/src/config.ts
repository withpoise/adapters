// The project's configuration of the runner: which journey files form which
// group, how Playwright runs them, and the disposable environment a group
// runs in. Project-specific setup, such as a stack's bootstrap and seeds,
// belongs here, never in the package.
import {
  type BatchConfig,
  type BatchConfigSpec,
  type BatchGroup,
  findConfigFile,
  loadBatchConfig,
  parseBatchConfig,
  readCommand,
  readRelativePath,
} from "@jensvansteen/stele-adapter-kit";

export interface PlaywrightSettings {
  /** The Playwright command without arguments. */
  playwright: string[];
}

export interface PlaywrightGroupSettings {
  /** The Playwright configuration file, relative to the configuration's folder. */
  playwrightConfig?: string;
}

export type RunnerConfig = BatchConfig<PlaywrightSettings, PlaywrightGroupSettings>;
export type Group = BatchGroup<PlaywrightGroupSettings>;

export const configFileName = "stele-runner-playwright.json";

export const configSpec: BatchConfigSpec<PlaywrightSettings, PlaywrightGroupSettings> = {
  defaultTimeoutSeconds: 1800,
  toolFields: ["playwright"],
  readTool: (value) => ({
    playwright: value["playwright"] === undefined ? ["npx", "playwright", "test"] : readCommand(value["playwright"], "playwright"),
  }),
  groupToolFields: ["playwrightConfig"],
  readGroupTool: (value, where) =>
    value["playwrightConfig"] === undefined
      ? {}
      : { playwrightConfig: readRelativePath(value["playwrightConfig"], `${where}.playwrightConfig`) },
};

/**
 * Reads a runner configuration strictly; every problem names its field.
 *
 * @implements req.runnerplaywright.ff6a52597297
 */
export function parseRunnerConfig(value: unknown, directory: string): RunnerConfig {
  return parseBatchConfig(value, directory, configSpec);
}

export function loadRunnerConfig(file: string): RunnerConfig {
  return loadBatchConfig(file, configSpec);
}

/** Finds the configuration file from a folder upwards. */
export function findRunnerConfig(start: string, exists: (file: string) => boolean): string {
  return findConfigFile(configFileName, start, exists);
}
