// One Stele batch of Playwright journeys: the shared environment lifecycle of
// @jensvansteen/stele-adapter-kit with Playwright as the tool. Playwright runs exactly the
// selected file and titles with its JSON reporter and its outputs in the
// run's evidence folder.
import path from "node:path";
import {
  type BatchResult,
  type ProcessRunner,
  runEnvironmentBatch,
  type Selection,
  type SteleArguments,
  selectGroup as selectBatchGroup,
} from "@jensvansteen/stele-adapter-kit";
import type { PlaywrightGroupSettings, RunnerConfig } from "./config.ts";

/**
 * Finds the group and file that Stele's file pattern names.
 *
 * @implements req.runnerplaywright.76a3b13d1e18 Map the file to its group
 */
export function selectGroup(config: RunnerConfig, filePattern: string): Selection<PlaywrightGroupSettings> {
  return selectBatchGroup(config, filePattern);
}

/** The Playwright command of a selection: exactly the file and titles, with the JSON reporter and outputs in the run folder. */
export function playwrightArguments(
  config: RunnerConfig,
  selection: Selection<PlaywrightGroupSettings>,
  stele: SteleArguments,
  runDir: string,
  companion?: string,
): string[] {
  return [
    ...config.tool.playwright,
    ...(selection.group.tool.playwrightConfig === undefined
      ? []
      : ["--config", path.join(config.directory, selection.group.tool.playwrightConfig)]),
    selection.file,
    ...(stele.grep === undefined ? [] : ["--grep", stele.grep]),
    companion ? "--reporter=json," + companion : "--reporter=json",
    "--output",
    path.join(runDir, "test-results"),
  ];
}

/** @implements req.runnerplaywright.4741e6a092e4 Forward the optional Poise reporter */
function reporterOptions(argv: readonly string[]): { argv: readonly string[]; companion?: string } {
  const last = argv.at(-1);
  const prefix = "--reporter=json,";
  if (!last?.startsWith(prefix)) return { argv };
  const companion = last.slice(prefix.length);
  if (!path.isAbsolute(companion) || companion.includes(",") || argv.slice(0, -1).some(arg => arg.startsWith("--reporter"))) {
    throw new Error("Expected one absolute companion reporter path after JSON");
  }
  return { argv: [...argv.slice(0, -1), "--reporter=json"], companion };
}

export interface PlaywrightBatchOptions {
  argv: readonly string[];
  config: RunnerConfig;
  environment?: NodeJS.ProcessEnv;
  processRunner?: ProcessRunner;
  now?: Date;
  suffix?: string;
  log?: (line: string) => void;
  signal?: AbortSignal;
}

/**
 * Runs one Stele batch and returns the exit code for Stele: Playwright's, the
 * environment's when it failed first, or 130 when the batch was interrupted.
 *
 * @implements req.runnerplaywright.76a3b13d1e18 Run in the group's environment
 * @implements req.runnerplaywright.76e2ac678bb2 Remove the environment unless a failed one is kept
 * @implements req.runnerplaywright.9d4bb77393d4 Hand Stele the report
 */
export function runBatch(options: PlaywrightBatchOptions): Promise<BatchResult> {
  const { argv, companion } = reporterOptions(options.argv);
  return runEnvironmentBatch({
    ...options,
    argv,
    toolName: "Playwright",
    tool: (selection, stele, context, config) => ({
      command: playwrightArguments(config, selection, stele, context.runDir, companion),
      env: { PLAYWRIGHT_JSON_OUTPUT_FILE: context.report },
    }),
  });
}
