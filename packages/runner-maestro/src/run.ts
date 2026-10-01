// The run inside a group's environment: the selected journeys of one file, on
// the simulator, each flow recorded, reported as a Playwright-shaped JSON
// report that Stele reads like any other journey's.
//
// 1. The cached native build is copied and given a JavaScript bundle exported
//    for this environment, then signed again.
// 2. The app is installed afresh on the simulator.
// 3. Each selected journey's flow runs while the simulator is recorded, into
//    `<run dir>/maestro/<flow>/`: the recording, Maestro's JUnit report and
//    log, and screenshots.
// 4. The outcomes are written as the report Stele reads.
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  type PlaywrightAttachment,
  type ProcessRunner,
  runProcess,
  runRequired,
  type ShapedOutcome,
  shapedReport,
} from "@jensvansteen/stele-adapter-kit";
import type { NativeBuild } from "./build.ts";
import { fillEnvironment, type MaestroConfig, type MaestroGroup } from "./config.ts";
import type { Device } from "./device.ts";
import { collectMaestroJourneys, type DeclaredMaestroJourney } from "./journey.ts";

/** The one project Maestro journeys run in, as Playwright names a browser project. */
export const maestroProject = "ios-simulator";

export interface ListedJourney {
  journey: DeclaredMaestroJourney;
  flowFile: string;
}

/** The subject Stele's title pattern is matched against, as Playwright's `--grep` does. */
export function grepSubject(file: string, title: string): string {
  return ` ${[maestroProject, file, title].join(" ")}`;
}

/** The journeys of a file that a title pattern selects, each with its flow, which must exist. */
export async function selectJourneys(options: {
  file: string;
  relativeFile: string;
  flows: string;
  grep?: string;
}): Promise<ListedJourney[]> {
  const filter = options.grep === undefined ? undefined : new RegExp(options.grep);
  const listed: ListedJourney[] = [];
  for (const journey of await collectMaestroJourneys(options.file)) {
    if (filter !== undefined && !filter.test(grepSubject(options.relativeFile, journey.title))) {
      continue;
    }
    const flowFile = path.join(options.flows, `${journey.flow}.yaml`);
    if (!existsSync(flowFile)) {
      throw new Error(`Journey "${journey.title}" names flow ${journey.flow}, but ${flowFile} does not exist`);
    }
    listed.push({ journey, flowFile });
  }
  return listed;
}

/** The screenshots worth attaching: the flow's own, and on a failure also Maestro's debug steps. */
export function journeyScreenshots(files: readonly string[], passed: boolean): string[] {
  return files.filter(
    (file) => file.split(path.sep).includes("takeScreenshot") || (!passed && file.split(path.sep).includes("screenshots")),
  );
}

/** The first failure message of Maestro's JUnit report, when it has one. */
export function junitFailure(xml: string): string | undefined {
  const match = /<failure[^>]*message="([^"]*)"/.exec(xml) ?? /<failure[^>]*>([^<]*)</.exec(xml);
  const message = match?.[1]?.trim();
  return message === undefined || message === ""
    ? undefined
    : message.replaceAll("&quot;", '"').replaceAll("&apos;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
}

async function filesWithExtension(directory: string, extension: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true, recursive: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
}

/**
 * A copy of the cached build carrying a bundle exported with this environment's
 * values, signed again and checked for every value.
 */
export async function prepareApp(options: {
  config: MaestroConfig;
  build: NativeBuild;
  workDirectory: string;
  environment: NodeJS.ProcessEnv;
  runner: ProcessRunner;
}): Promise<string> {
  const { config, build } = options;
  const bundle = config.tool.app.bundle;
  if (bundle === undefined) {
    return build.app;
  }
  const app = path.join(options.workDirectory, path.basename(build.app));
  await rm(options.workDirectory, { recursive: true, force: true });
  await mkdir(options.workDirectory, { recursive: true });
  await cp(build.app, app, { recursive: true, verbatimSymlinks: true });
  const values = Object.fromEntries(
    Object.entries(bundle.values).map(([name, value]) => [name, fillEnvironment(value, options.environment)]),
  );
  const [program = "", ...args] = bundle.command.map((part) => part.replaceAll("{app}", app));
  await runRequired(options.runner, {
    command: program,
    args,
    cwd: path.join(config.directory, config.tool.app.root),
    env: { ...options.environment, ...config.tool.app.buildEnv, ...bundle.env, ...values },
    timeoutMs: 20 * 60_000,
    streamOutput: true,
  });
  const [codesign = "codesign", ...codesignArgs] = config.tool.codesign;
  await runRequired(options.runner, {
    command: codesign,
    args: [...codesignArgs, "--force", "--sign", "-", "--timestamp=none", "--entitlements", build.entitlements, app],
    cwd: options.workDirectory,
  });
  const exported = await readFile(path.join(app, bundle.check), "utf8");
  for (const value of Object.values(values).filter((entry) => entry !== "")) {
    if (!exported.includes(value)) {
      throw new Error(`The exported bundle does not carry ${value}; the app is not usable`);
    }
  }
  return app;
}

async function waitUntilReady(config: MaestroConfig, runner: ProcessRunner, environment: NodeJS.ProcessEnv): Promise<void> {
  const ready = config.tool.app.ready;
  if (ready === undefined) {
    return;
  }
  const deadline = Date.now() + ready.timeoutSeconds * 1000;
  const [program = "", ...args] = ready.command.map((part) => fillEnvironment(part, environment));
  for (;;) {
    const result = await runner({ command: program, args, cwd: config.directory, env: environment, timeoutMs: 60_000 });
    if (result.exitCode === 0) {
      return;
    }
    if (Date.now() >= deadline) {
      throw new Error(`${program} ${args.join(" ")} did not succeed within ${String(ready.timeoutSeconds)} seconds`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
}

export interface MaestroRunOptions {
  config: MaestroConfig;
  group: MaestroGroup;
  /** The absolute path of the journey file. */
  file: string;
  grep?: string;
  runDir: string;
  report: string;
  build: NativeBuild;
  device: Device;
  environment?: NodeJS.ProcessEnv;
  runner?: ProcessRunner;
  log?: (line: string) => void;
}

/**
 * Runs the selected journeys and writes the report; returns 0 when every one
 * passed.
 *
 * @implements req.runnermaestro.998abf9b3a5d Run the selected journeys recorded
 * @implements req.runnermaestro.38087d43cee7 Report them as Playwright does
 */
export async function runJourneys(options: MaestroRunOptions): Promise<number> {
  const environment = options.environment ?? process.env;
  const runner = options.runner ?? runProcess;
  const log = options.log ?? ((line: string) => process.stdout.write(`[maestro] ${line}\n`));
  const { config } = options;
  const relativeFile = path.relative(config.directory, options.file).split(path.sep).join("/");
  const startedAt = new Date();
  const outcomes: ShapedOutcome[] = [];
  const errors: string[] = [];
  const workDirectory = path.join(options.runDir, ".app");
  const source = await readFile(options.file, "utf8").catch(() => "");
  try {
    const selected = await selectJourneys({
      file: options.file,
      relativeFile,
      flows: path.join(config.directory, options.group.tool.flows),
      ...(options.grep === undefined ? {} : { grep: options.grep }),
    });
    if (selected.length === 0) {
      throw new Error("No journeys selected");
    }
    const app = await prepareApp({ config, build: options.build, workDirectory, environment, runner });
    const udid = await options.device.ensure();
    log(`installing ${config.tool.app.id} on simulator ${udid}`);
    await options.device.install(udid, config.tool.app.id, app);
    await waitUntilReady(config, runner, environment);
    const flowEnv = Object.fromEntries(
      Object.entries(config.tool.flowEnv).map(([name, value]) => [name, fillEnvironment(value.replaceAll("{appId}", config.tool.app.id), environment)]),
    );
    for (const [index, entry] of selected.entries()) {
      log(`journey ${String(index + 1)}/${String(selected.length)}: ${entry.journey.title}`);
      const outcome = await runJourney({ config, udid, entry, relativeFile, source, flowEnv, runDir: options.runDir, device: options.device, runner });
      log(`${outcome.status}: ${entry.journey.title}`);
      outcomes.push(outcome);
    }
  } catch (error) {
    errors.push((error as Error).message);
    process.stderr.write(`[maestro] ${(error as Error).message}\n`);
  } finally {
    await rm(workDirectory, { recursive: true, force: true });
  }
  const report = shapedReport({ rootDir: config.directory, project: maestroProject, outcomes, startedAt, finishedAt: new Date(), errors });
  await mkdir(path.dirname(options.report), { recursive: true });
  await writeFile(options.report, `${JSON.stringify(report, null, 2)}\n`);
  return errors.length > 0 || outcomes.some((outcome) => outcome.status === "failed") ? 1 : 0;
}

function journeyLine(source: string, title: string): number {
  return source.split("\n").findIndex((line) => line.includes(JSON.stringify(title).slice(1, -1))) + 1;
}

async function runJourney(options: {
  config: MaestroConfig;
  udid: string;
  entry: ListedJourney;
  relativeFile: string;
  source: string;
  flowEnv: Record<string, string>;
  runDir: string;
  device: Device;
  runner: ProcessRunner;
}): Promise<ShapedOutcome> {
  const { entry } = options;
  const outputDirectory = path.join(options.runDir, "maestro", entry.journey.flow);
  await rm(outputDirectory, { recursive: true, force: true });
  await mkdir(outputDirectory, { recursive: true });
  const video = path.join(outputDirectory, "recording.mp4");
  const junit = path.join(outputDirectory, "report.xml");
  const started = Date.now();
  const recording = await options.device.record(options.udid, video);
  const [program = "maestro", ...prefix] = options.config.tool.maestro;
  let result;
  try {
    result = await options.runner({
      command: program,
      args: [
        ...prefix,
        "test",
        "--device",
        options.udid,
        "--no-ansi",
        entry.flowFile,
        ...Object.entries({ ...entry.journey.env, ...options.flowEnv }).flatMap(([key, value]) => ["-e", `${key}=${value}`]),
        "--format",
        "junit",
        "--output",
        junit,
        "--test-output-dir",
        outputDirectory,
        "--debug-output",
        path.join(outputDirectory, "debug"),
        "--flatten-debug-output",
      ],
      // Maestro writes `takeScreenshot` files relative to the working directory.
      cwd: outputDirectory,
      env: { ...process.env, MAESTRO_CLI_NO_ANALYTICS: "1", MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: "true" },
      timeoutMs: 20 * 60_000,
      streamOutput: true,
    });
  } finally {
    await recording.stop();
  }
  const output = `${result.stdout}${result.stderr}`;
  await writeFile(path.join(outputDirectory, "maestro.log"), output);
  const passed = result.exitCode === 0 && !result.timedOut;
  const failure = passed ? undefined : junitFailure(await readFile(junit, "utf8").catch(() => ""));
  const attachments: PlaywrightAttachment[] = [
    ...(existsSync(video) ? [{ name: "video", contentType: "video/mp4", path: video }] : []),
    ...journeyScreenshots(await filesWithExtension(outputDirectory, ".png"), passed).map((screenshot) => ({
      name: path.basename(screenshot, ".png"),
      contentType: "image/png",
      path: screenshot,
    })),
  ];
  return {
    file: options.relativeFile,
    title: entry.journey.title,
    status: passed ? "passed" : "failed",
    startTime: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    line: journeyLine(options.source, entry.journey.title),
    attachments,
    ...(passed
      ? {}
      : {
          error:
            `Maestro flow ${entry.journey.flow} failed (exit ${String(result.exitCode)}${result.timedOut ? ", timed out" : ""})` +
            `${failure === undefined ? "" : `: ${failure}`}\n${output.split("\n").slice(-40).join("\n")}`,
        }),
  };
}
