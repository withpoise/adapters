// The lifecycle of one Stele batch that runs inside a disposable environment,
// shared by the Playwright and Maestro runners. Stele appends `'<file
// pattern>' --grep '<title pattern>' --reporter=json` to the runner command
// and sets PLAYWRIGHT_JSON_OUTPUT_FILE. The batch finds the configured group
// that owns the file, prepares what lives outside the environment (such as a
// simulator and a native build), runs the tool inside the group's environment,
// keeps the evidence under `<artifacts>/<run id>/<group>/`, and copies the
// tool's JSON report to the file Stele reads. The environment is removed
// whatever the outcome, unless the retain variable keeps a failed one.
import { randomUUID } from "node:crypto";
import { existsSync, globSync, readFileSync, realpathSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { type ProcessResult, type ProcessRunner, runProcess } from "./process.ts";
import {
  matchesFilePattern,
  parseSteleArguments,
  type Retention,
  retentionFrom,
  type SteleArguments,
  steleRunId,
} from "./stele-arguments.ts";

export interface GroupEnvironment {
  /** A command the tool's command is appended to, which starts the environment, runs its caller, and removes it. */
  wrap?: string[];
  /** A command that starts the environment; it may write `{runDir}/environment.json` with variables for the tool. */
  setup?: string[];
  /** A command that removes the environment; skipped for a failed run when retention keeps it. */
  teardown?: string[];
}

export interface BatchGroup<G> {
  id: string;
  /** Globs of the group's test files, relative to the configuration's folder. */
  files: string[];
  /** The folder the environment and the tool run from, relative to the configuration's folder. */
  cwd: string;
  env: Record<string, string>;
  environment: GroupEnvironment;
  timeoutSeconds: number;
  /** The tool's own settings of the group. */
  tool: G;
}

export interface BatchConfig<T, G> {
  /** The configuration file's folder, to which every path is relative. */
  directory: string;
  /** Where each run's evidence goes, as `<artifacts>/<run id>/<group>/`. */
  artifacts: string;
  /** The variable that keeps a failed run's environment when it is 1 or true. */
  retainVariable: string;
  groups: BatchGroup<G>[];
  /** The tool's own settings. */
  tool: T;
}

/** How a runner reads its own fields beside the shared ones. */
export interface BatchConfigSpec<T, G> {
  defaultTimeoutSeconds: number;
  toolFields: string[];
  readTool: (value: Record<string, unknown>) => T;
  groupToolFields: string[];
  readGroupTool: (value: Record<string, unknown>, where: string) => G;
}

const groupId = /^[a-z0-9][a-z0-9_-]*$/;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Refuses a field that is not one of `allowed`, naming it. */
export function onlyFields(value: Record<string, unknown>, where: string, allowed: string[]): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new Error(`${where}: ${key} is not a field of the runner configuration`);
    }
  }
}

/** A non-empty argument list. */
export function readCommand(value: unknown, where: string): string[] {
  if (!Array.isArray(value) || value.length === 0 || !value.every((part) => typeof part === "string" && part !== "")) {
    throw new Error(`${where} must be a non-empty list of arguments`);
  }
  return value as string[];
}

/** A path relative to the configuration. */
export function readRelativePath(value: unknown, where: string): string {
  if (typeof value !== "string" || value === "" || path.isAbsolute(value)) {
    throw new Error(`${where} must be a path relative to the configuration`);
  }
  return value;
}

/** A map of variable names to strings. */
export function readVariables(value: unknown, where: string): Record<string, string> {
  if (!isRecord(value) || !Object.values(value).every((entry) => typeof entry === "string")) {
    throw new Error(`${where} must map names to strings`);
  }
  return value as Record<string, string>;
}

function readEnvironment(value: unknown, where: string): GroupEnvironment {
  if (!isRecord(value)) {
    throw new Error(`${where} must be an object`);
  }
  onlyFields(value, where, ["wrap", "setup", "teardown"]);
  const environment: GroupEnvironment = {};
  for (const name of ["wrap", "setup", "teardown"] as const) {
    if (value[name] !== undefined) {
      environment[name] = readCommand(value[name], `${where}.${name}`);
    }
  }
  if (environment.wrap !== undefined && (environment.setup !== undefined || environment.teardown !== undefined)) {
    throw new Error(`${where} takes either wrap or setup and teardown`);
  }
  return environment;
}

function readGroup<G>(value: unknown, index: number, seen: Set<string>, spec: BatchConfigSpec<unknown, G>): BatchGroup<G> {
  const where = `groups[${String(index)}]`;
  if (!isRecord(value)) {
    throw new Error(`${where} must be an object`);
  }
  onlyFields(value, where, ["id", "files", "cwd", "env", "environment", "timeoutSeconds", ...spec.groupToolFields]);
  const { id, files, cwd, env, environment, timeoutSeconds } = value;
  if (typeof id !== "string" || !groupId.test(id) || seen.has(id)) {
    throw new Error(`${where}.id must be a new lowercase group id`);
  }
  seen.add(id);
  if (!Array.isArray(files) || files.length === 0 || !files.every((file) => typeof file === "string" && file !== "")) {
    throw new Error(`${where}.files must list at least one glob`);
  }
  if (timeoutSeconds !== undefined && (typeof timeoutSeconds !== "number" || !Number.isInteger(timeoutSeconds) || timeoutSeconds <= 0)) {
    throw new Error(`${where}.timeoutSeconds must be a positive integer`);
  }
  return {
    id,
    files: files as string[],
    cwd: cwd === undefined ? "." : readRelativePath(cwd, `${where}.cwd`),
    env: env === undefined ? {} : readVariables(env, `${where}.env`),
    environment: environment === undefined ? {} : readEnvironment(environment, `${where}.environment`),
    timeoutSeconds: typeof timeoutSeconds === "number" ? timeoutSeconds : spec.defaultTimeoutSeconds,
    tool: spec.readGroupTool(value, where),
  };
}

/** Reads a runner configuration strictly; every problem names its field. */
export function parseBatchConfig<T, G>(value: unknown, directory: string, spec: BatchConfigSpec<T, G>): BatchConfig<T, G> {
  if (!isRecord(value)) {
    throw new Error("the runner configuration must be an object");
  }
  onlyFields(value, "configuration", ["artifacts", "retainVariable", "groups", ...spec.toolFields]);
  const { artifacts, retainVariable, groups } = value;
  if (!Array.isArray(groups) || groups.length === 0) {
    throw new Error("groups must list at least one group");
  }
  if (retainVariable !== undefined && (typeof retainVariable !== "string" || !/^[A-Z][A-Z0-9_]*$/.test(retainVariable))) {
    throw new Error("retainVariable must be an environment variable name");
  }
  const seen = new Set<string>();
  return {
    directory,
    artifacts: artifacts === undefined ? "artifacts/e2e" : readRelativePath(artifacts, "artifacts"),
    retainVariable: typeof retainVariable === "string" ? retainVariable : "STELE_RUNNER_RETAIN",
    groups: groups.map((group, index) => readGroup(group, index, seen, spec)),
    tool: spec.readTool(value),
  };
}

/** Reads a configuration file. */
export function loadBatchConfig<T, G>(file: string, spec: BatchConfigSpec<T, G>): BatchConfig<T, G> {
  const absolute = path.resolve(file);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(absolute, "utf8"));
  } catch (error) {
    throw new Error(`cannot read the runner configuration ${absolute}: ${(error as Error).message}`);
  }
  return parseBatchConfig(value, path.dirname(absolute), spec);
}

/** Finds a configuration file from a folder upwards. */
export function findConfigFile(name: string, start: string, exists: (file: string) => boolean): string {
  for (let directory = path.resolve(start); ; directory = path.dirname(directory)) {
    const candidate = path.join(directory, name);
    if (exists(candidate)) {
      return candidate;
    }
    if (path.dirname(directory) === directory) {
      throw new Error(`no ${name} from ${start} upwards; pass --config <file>`);
    }
  }
}

export interface Selection<G> {
  group: BatchGroup<G>;
  /** The absolute path of the selected test file. */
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
 */
export function selectGroup<T, G>(config: BatchConfig<T, G>, filePattern: string): Selection<G> {
  const matches: Selection<G>[] = [];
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
    throw new Error(`No test file of a configured group matches ${filePattern}; check the groups' files globs`);
  }
  const groups = new Set(matches.map((match) => match.group.id));
  if (groups.size > 1) {
    throw new Error(`${filePattern} matches test files of several groups: ${[...groups].join(", ")}`);
  }
  return first;
}

export interface RunContext {
  runId: string;
  group: string;
  retention: Retention;
  /** The run's evidence folder. */
  runDir: string;
  configDir: string;
  /** Where the tool writes its JSON report, in the run folder. */
  report: string;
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

/** The tool's command inside the environment; it writes its JSON report to `context.report`. */
export type ToolCommand<T, G> = (
  selection: Selection<G>,
  stele: SteleArguments,
  context: RunContext,
  config: BatchConfig<T, G>,
) => { command: string[]; env?: Record<string, string> };

/** What must exist before the environment starts, such as a locked simulator; released after the batch. */
export type Preparation<G> = (
  selection: Selection<G>,
  context: RunContext,
) => Promise<{ release: () => Promise<void>; env?: Record<string, string> }>;

export interface BatchOptions<T, G> {
  argv: readonly string[];
  config: BatchConfig<T, G>;
  tool: ToolCommand<T, G>;
  /** The tool's name in messages, such as Playwright. */
  toolName: string;
  prepare?: Preparation<G>;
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
  return readVariables(JSON.parse(await readFile(file, "utf8")), file);
}

function describe(result: ProcessResult): string {
  return result.timedOut ? "timed out" : `exited with ${String(result.exitCode)}`;
}

function exitOf(result: ProcessResult): number {
  return result.timedOut ? 124 : result.exitCode;
}

/**
 * Runs one Stele batch and returns the exit code for Stele: the tool's, the
 * preparation's or the environment's when they failed first, or 130 when the
 * batch was interrupted.
 */
export async function runEnvironmentBatch<T, G>(options: BatchOptions<T, G>): Promise<BatchResult> {
  const environment = options.environment ?? process.env;
  const runner = options.processRunner ?? runProcess;
  const log = options.log ?? ((line: string) => process.stdout.write(`${line}\n`));
  const stele = parseSteleArguments(options.argv);
  const selection = selectGroup(options.config, stele.filePattern);
  const retention = retentionFrom(environment, options.config.retainVariable);
  const runId = steleRunId(selection.group.id, options.now ?? new Date(), options.suffix ?? randomUUID().slice(0, 8));
  const runDir = path.join(options.config.directory, options.config.artifacts, runId, selection.group.id);
  const context: RunContext = {
    runId,
    group: selection.group.id,
    retention,
    runDir,
    configDir: options.config.directory,
    report: path.join(runDir, "report.json"),
  };
  await mkdir(runDir, { recursive: true });
  const steleReport = environment["PLAYWRIGHT_JSON_OUTPUT_FILE"];
  log(
    `Stele → group ${selection.group.id} (${path.relative(options.config.directory, selection.file)}), run ${runId}` +
      (stele.grep === undefined ? "" : `, titles ${stele.grep}`),
  );
  const steps: Record<string, string> = {};
  let exitCode = 0;
  let preparation: Awaited<ReturnType<Preparation<G>>> | undefined;
  if (options.prepare !== undefined) {
    try {
      preparation = await options.prepare(selection, context);
      steps["prepare"] = "done";
    } catch (error) {
      steps["prepare"] = (error as Error).message;
      process.stderr.write(`${selection.group.id}: could not prepare the run: ${(error as Error).message}\n`);
      exitCode = 1;
    }
  }
  try {
    if (exitCode === 0) {
      exitCode = await runInEnvironment(options, selection, stele, context, runner, log, steps, preparation?.env ?? {});
    }
  } finally {
    await preparation?.release();
  }
  if (options.signal?.aborted === true) {
    exitCode = 130;
  }
  const reported = existsSync(context.report);
  if (steleReport !== undefined && steleReport !== "") {
    if (reported) {
      await mkdir(path.dirname(steleReport), { recursive: true });
      await copyFile(context.report, steleReport);
    } else {
      // Without a report Stele records the batch as incomplete, with this output.
      process.stderr.write(`No ${options.toolName} report was written; see ${runDir}\n`);
    }
  }
  await writeFile(
    path.join(runDir, "run.json"),
    `${JSON.stringify({ runId, group: selection.group.id, file: selection.file, grep: stele.grep ?? null, retention, steps, exitCode, reported }, null, 2)}\n`,
  );
  log(`Evidence: ${runDir}`);
  return { exitCode, runDir, reported };
}

async function runInEnvironment<T, G>(
  options: BatchOptions<T, G>,
  selection: Selection<G>,
  stele: SteleArguments,
  context: RunContext,
  runner: ProcessRunner,
  log: (line: string) => void,
  steps: Record<string, string>,
  prepared: Record<string, string>,
): Promise<number> {
  const base: NodeJS.ProcessEnv = {
    ...(options.environment ?? process.env),
    ...prepared,
    STELE_RUN_ID: context.runId,
    STELE_RUN_DIR: context.runDir,
  };
  // Stele's own report file is never the tool's.
  delete base["PLAYWRIGHT_JSON_OUTPUT_FILE"];
  for (const [name, value] of Object.entries(selection.group.env)) {
    base[name] = fill(value, context);
  }
  const cwd = path.join(options.config.directory, selection.group.cwd);
  const timeoutMs = selection.group.timeoutSeconds * 1000;
  const invoke = (command: string[], env: NodeJS.ProcessEnv): Promise<ProcessResult> => {
    const [program = "", ...args] = command.map((part) => fill(part, context));
    return runner({
      command: program,
      args,
      cwd,
      env,
      timeoutMs,
      streamOutput: true,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
  };
  const tool = options.tool(selection, stele, context, options.config);
  const toolEnv = (extra: Record<string, string>): NodeJS.ProcessEnv => ({ ...base, ...extra, ...(tool.env ?? {}) });
  const { wrap, setup, teardown } = selection.group.environment;
  if (wrap !== undefined) {
    const result = await invoke([...wrap, ...tool.command], toolEnv({}));
    steps["wrap"] = describe(result);
    return exitOf(result);
  }
  let exitCode = 0;
  let started = true;
  if (setup !== undefined) {
    const result = await invoke(setup, base);
    steps["setup"] = describe(result);
    if (result.exitCode !== 0 || result.timedOut) {
      started = false;
      exitCode = exitOf(result);
      log(`The environment of ${selection.group.id} did not start (${describe(result)})`);
    }
  }
  if (started) {
    const result = await invoke(tool.command, toolEnv(await readEnvironmentFile(path.join(context.runDir, "environment.json"))));
    steps[options.toolName.toLowerCase()] = describe(result);
    exitCode = exitOf(result);
  }
  if (teardown !== undefined) {
    if (exitCode !== 0 && context.retention === "retain-on-failure") {
      steps["teardown"] = "skipped: retained for inspection";
      log(`The failed environment of ${selection.group.id} was kept; remove it with its teardown command`);
    } else {
      steps["teardown"] = describe(await invoke(teardown, base));
    }
  }
  return exitCode;
}
