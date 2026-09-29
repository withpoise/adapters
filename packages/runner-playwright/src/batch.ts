// One Stele batch: Stele appends `'<file pattern>' --grep '<title pattern>'
// --reporter=json` to the runner command and sets PLAYWRIGHT_JSON_OUTPUT_FILE.
// The batch finds the group that owns the file, runs exactly that file and
// title selection with Playwright inside the group's disposable environment,
// keeps the evidence under `<artifacts>/<run id>/<group>/`, and copies
// Playwright's JSON report to the file Stele reads. The environment is removed
// whatever the outcome, unless the retain variable keeps a failed one.
import { randomUUID } from "node:crypto";
import { existsSync, globSync, realpathSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  matchesFilePattern,
  type ProcessResult,
  type ProcessRunner,
  parseSteleArguments,
  type Retention,
  retentionFrom,
  runProcess,
  type SteleArguments,
  steleRunId,
} from "@stele/adapter-kit";
import type { Group, RunnerConfig } from "./config.ts";

export interface Selection {
  group: Group;
  /** The absolute path of the selected journey file. */
  file: string;
}

function realPath(file: string): string {
  try {
    return realpathSync(file);
  } catch {
    return file;
  }
}

/**
 * Finds the group and file that Stele's file pattern names. A pattern that
 * matches no group's file, or files of several groups, is refused: a journey
 * means something only inside its group's environment.
 *
 * @implements req.runnerplaywright.76a3b13d1e18 Map the file to its group
 */
export function selectGroup(config: RunnerConfig, filePattern: string): Selection {
  const matches: Selection[] = [];
  for (const group of config.groups) {
    for (const file of globSync(group.files, { cwd: config.directory })) {
      const absolute = path.join(config.directory, file);
      if (matchesFilePattern(filePattern, absolute, realPath(absolute))) {
        matches.push({ group, file: absolute });
      }
    }
  }
  const [first] = matches;
  if (first === undefined) {
    throw new Error(`No journey file of a configured group matches ${filePattern}; check the groups' files globs`);
  }
  const groups = new Set(matches.map((match) => match.group.id));
  if (groups.size > 1) {
    throw new Error(`${filePattern} matches journeys of several groups: ${[...groups].join(", ")}`);
  }
  return first;
}

export interface RunContext {
  runId: string;
  group: string;
  retention: Retention;
  runDir: string;
  configDir: string;
}

/** Replaces `{runId}`, `{group}`, `{retention}`, `{runDir}`, and `{configDir}` in a value. */
export function fill(value: string, context: RunContext): string {
  return value
    .replaceAll("{runId}", context.runId)
    .replaceAll("{group}", context.group)
    .replaceAll("{retention}", context.retention)
    .replaceAll("{runDir}", context.runDir)
    .replaceAll("{configDir}", context.configDir);
}

/** The Playwright command of a selection: exactly the file and titles, with the JSON reporter and outputs in the run folder. */
export function playwrightArguments(config: RunnerConfig, selection: Selection, stele: SteleArguments, runDir: string): string[] {
  const [program = "npx", ...rest] = config.playwright;
  return [
    program,
    ...rest,
    ...(selection.group.playwrightConfig === undefined
      ? []
      : ["--config", path.join(config.directory, selection.group.playwrightConfig)]),
    selection.file,
    ...(stele.grep === undefined ? [] : ["--grep", stele.grep]),
    "--reporter=json",
    "--output",
    path.join(runDir, "test-results"),
  ];
}

export interface BatchOptions {
  argv: readonly string[];
  config: RunnerConfig;
  environment?: NodeJS.ProcessEnv;
  processRunner?: ProcessRunner;
  now?: Date;
  suffix?: string;
  log?: (line: string) => void;
  signal?: AbortSignal;
}

export interface BatchResult {
  exitCode: number;
  runDir: string;
  reported: boolean;
}

async function readEnvironmentFile(file: string): Promise<Record<string, string>> {
  if (!existsSync(file)) {
    return {};
  }
  const value: unknown = JSON.parse(await readFile(file, "utf8"));
  if (typeof value !== "object" || value === null || Array.isArray(value) || !Object.values(value).every((entry) => typeof entry === "string")) {
    throw new Error(`${file} must map variable names to strings`);
  }
  return value as Record<string, string>;
}

function describe(result: ProcessResult): string {
  return result.timedOut ? "timed out" : `exited with ${String(result.exitCode)}`;
}

/**
 * Runs one Stele batch and returns the exit code for Stele: Playwright's, the
 * environment's when it failed first, or 130 when the batch was interrupted.
 *
 * @implements req.runnerplaywright.76a3b13d1e18 Run in the group's environment
 * @implements req.runnerplaywright.76e2ac678bb2 Remove the environment unless a failed one is kept
 * @implements req.runnerplaywright.9d4bb77393d4 Hand Stele the report
 */
export async function runBatch(options: BatchOptions): Promise<BatchResult> {
  const environment = options.environment ?? process.env;
  const runner = options.processRunner ?? runProcess;
  const log = options.log ?? ((line: string) => process.stdout.write(`${line}\n`));
  const stele = parseSteleArguments(options.argv);
  const selection = selectGroup(options.config, stele.filePattern);
  const retention = retentionFrom(environment, options.config.retainVariable);
  const runId = steleRunId(selection.group.id, options.now ?? new Date(), options.suffix ?? randomUUID().slice(0, 8));
  const runDir = path.join(options.config.directory, options.config.artifacts, runId, selection.group.id);
  const context: RunContext = { runId, group: selection.group.id, retention, runDir, configDir: options.config.directory };
  await mkdir(runDir, { recursive: true });
  const steleReport = environment["PLAYWRIGHT_JSON_OUTPUT_FILE"];
  const report = path.join(runDir, "report.json");
  log(`Stele → group ${selection.group.id} (${path.relative(options.config.directory, selection.file)}), run ${runId}${stele.grep === undefined ? "" : `, titles ${stele.grep}`}`);

  const base: NodeJS.ProcessEnv = { ...environment, STELE_RUN_ID: runId, STELE_RUN_DIR: runDir };
  for (const [name, value] of Object.entries(selection.group.env)) {
    base[name] = fill(value, context);
  }
  const cwd = path.join(options.config.directory, selection.group.cwd);
  const timeoutMs = selection.group.timeoutSeconds * 1000;
  const invoke = (command: string[], env: NodeJS.ProcessEnv): Promise<ProcessResult> => {
    const [program = "", ...args] = command.map((part) => fill(part, context));
    return runner({ command: program, args, cwd, env, timeoutMs, streamOutput: true, ...(options.signal === undefined ? {} : { signal: options.signal }) });
  };
  const playwright = playwrightArguments(options.config, selection, stele, runDir);
  const playwrightEnv = (extra: Record<string, string>): NodeJS.ProcessEnv => ({ ...base, ...extra, PLAYWRIGHT_JSON_OUTPUT_FILE: report });

  const steps: Record<string, number | string> = {};
  let exitCode: number;
  const { wrap, setup, teardown } = selection.group.environment;
  if (wrap !== undefined) {
    const result = await invoke([...wrap, ...playwright], playwrightEnv({}));
    steps["wrap"] = describe(result);
    exitCode = result.timedOut ? 124 : result.exitCode;
  } else {
    let setupFailed = false;
    exitCode = 0;
    if (setup !== undefined) {
      const result = await invoke(setup, base);
      steps["setup"] = describe(result);
      setupFailed = result.exitCode !== 0 || result.timedOut;
      if (setupFailed) {
        exitCode = result.timedOut ? 124 : result.exitCode;
        log(`The environment of ${selection.group.id} did not start (${describe(result)})`);
      }
    }
    if (!setupFailed) {
      const extra = await readEnvironmentFile(path.join(runDir, "environment.json"));
      const result = await invoke(playwright, playwrightEnv(extra));
      steps["playwright"] = describe(result);
      exitCode = result.timedOut ? 124 : result.exitCode;
    }
    if (teardown !== undefined) {
      if (exitCode !== 0 && retention === "retain-on-failure") {
        steps["teardown"] = "skipped: retained for inspection";
        log(`The failed environment of ${selection.group.id} was kept; remove it with its teardown command`);
      } else {
        const result = await invoke(teardown, base);
        steps["teardown"] = describe(result);
      }
    }
  }
  if (options.signal?.aborted === true) {
    exitCode = 130;
  }

  const reported = existsSync(report);
  if (steleReport !== undefined && steleReport !== "") {
    if (reported) {
      await mkdir(path.dirname(steleReport), { recursive: true });
      await copyFile(report, steleReport);
    } else {
      // Without a report Stele records the batch as incomplete, with this output.
      process.stderr.write(`No Playwright report was written; see ${runDir}\n`);
    }
  }
  await writeFile(
    path.join(runDir, "run.json"),
    `${JSON.stringify({ runId, group: selection.group.id, file: selection.file, grep: stele.grep ?? null, retention, steps, exitCode, reported }, null, 2)}\n`,
  );
  log(`Evidence: ${runDir}`);
  return { exitCode, runDir, reported };
}
