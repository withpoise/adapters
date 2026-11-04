import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pngSize, runRequired, runProcess, type ProcessRunner, type UiEnvironment } from "@jensvansteen/stele-adapter-kit";
import type { NativeCaptureCommand } from "./config.ts";

/** Produces a fresh image using the project's native test or Maestro hook.
 * @implements req.nativecapture.50298ab983a1
 */
export async function nativeScreenshot(hook: NativeCaptureCommand, route: string, variant: string, environment: UiEnvironment, runner: ProcessRunner = runProcess): Promise<Buffer> {
  const output = await mkdtemp(path.join(tmpdir(), "stele-native-"));
  try {
    const [command, ...args] = hook.command;
    if (command === undefined) throw new Error("native capture command is empty");
    await runRequired(runner, {
      command, args, cwd: path.resolve(hook.cwd), timeoutMs: hook.timeoutMs,
      env: { ...process.env, STELE_CAPTURE_OUTPUT: output, STELE_CAPTURE_ROUTE: route, STELE_CAPTURE_VARIANT: variant, STELE_CAPTURE_ENVIRONMENT: JSON.stringify(environment) },
    });
    const png = await readFile(path.join(output, "actual.png"));
    pngSize(png);
    return png;
  } finally {
    await rm(output, { recursive: true, force: true });
  }
}
