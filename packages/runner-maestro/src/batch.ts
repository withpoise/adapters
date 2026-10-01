// One Stele batch of Maestro journeys: the shared environment lifecycle of
// @jensvansteen/stele-adapter-kit. Before the environment starts, the batch takes the
// machine's simulator and the cached native build, so a long first build never
// holds an environment or its timeout. Inside the environment it runs this
// package's `run` command, which writes the report Stele reads.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { acquireLock, type BatchResult, type ProcessRunner, runEnvironmentBatch, runProcess } from "@jensvansteen/stele-adapter-kit";
import { ensureNativeBuild } from "./build.ts";
import type { MaestroConfig } from "./config.ts";

/** The variable that tells the run inside the environment where the native build is. */
export const nativeBuildVariable = "STELE_MAESTRO_NATIVE_BUILD";

const here = fileURLToPath(import.meta.url);
/** This package's command, as the same kind of file as this module (`.ts` in development, `.js` when built). */
export const cliFile = path.join(path.dirname(here), `cli${path.extname(here)}`);

export interface MaestroBatchOptions {
  argv: readonly string[];
  configFile: string;
  config: MaestroConfig;
  environment?: NodeJS.ProcessEnv;
  processRunner?: ProcessRunner;
  now?: Date;
  suffix?: string;
  log?: (line: string) => void;
  signal?: AbortSignal;
}

/**
 * Runs one Stele batch of Maestro journeys and returns the exit code for
 * Stele.
 *
 * @implements req.runnermaestro.e7deab2caf6d
 */
export function runMaestroBatch(options: MaestroBatchOptions): Promise<BatchResult> {
  const runner = options.processRunner ?? runProcess;
  const log = options.log ?? ((line: string) => process.stdout.write(`[maestro] ${line}\n`));
  return runEnvironmentBatch({
    ...options,
    toolName: "Maestro",
    prepare: async (selection, context) => {
      const release = await acquireLock(
        path.join(options.config.directory, options.config.tool.simulator.lock),
        `${context.runId}/${selection.group.id}`,
        "iOS simulator",
      );
      try {
        const build = await ensureNativeBuild({ config: options.config, runner, log });
        return { release, env: { [nativeBuildVariable]: build.directory } };
      } catch (error) {
        await release();
        throw error;
      }
    },
    tool: (selection, stele, context) => ({
      command: [
        process.execPath,
        cliFile,
        "run",
        "--config",
        options.configFile,
        "--group",
        selection.group.id,
        "--file",
        selection.file,
        ...(stele.grep === undefined ? [] : ["--grep", stele.grep]),
        "--run-dir",
        context.runDir,
        "--report",
        context.report,
      ],
    }),
  });
}
