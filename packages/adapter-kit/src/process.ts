// The process boundary every adapter uses: run a command, capture and
// optionally stream its output, stop it after a timeout or on abort.
import { spawn } from "node:child_process";

export interface ProcessResult {
  exitCode: number;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
}

export interface ProcessInvocation {
  command: string;
  args: readonly string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Also write the output to this process's standard output and error. */
  streamOutput?: boolean;
  /** Observe output as it arrives. */
  onOutput?: (text: string, stream: "stdout" | "stderr") => void;
}

export type ProcessRunner = (invocation: ProcessInvocation) => Promise<ProcessResult>;

export const runProcess: ProcessRunner = (invocation) =>
  new Promise((resolve, reject) => {
    const child = spawn(invocation.command, invocation.args, {
      cwd: invocation.cwd,
      env: invocation.env ?? process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    child.stdout.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      stdout += text;
      invocation.onOutput?.(text, "stdout");
      if (invocation.streamOutput === true) {
        process.stdout.write(text);
      }
    });
    child.stderr.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      stderr += text;
      invocation.onOutput?.(text, "stderr");
      if (invocation.streamOutput === true) {
        process.stderr.write(text);
      }
    });
    const terminate = (): void => {
      child.kill("SIGTERM");
    };
    const timeout =
      invocation.timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            timedOut = true;
            terminate();
          }, invocation.timeoutMs);
    invocation.signal?.addEventListener("abort", terminate, { once: true });
    const finish = (): void => {
      settled = true;
      if (timeout !== undefined) {
        clearTimeout(timeout);
      }
      invocation.signal?.removeEventListener("abort", terminate);
    };
    child.on("error", (error) => {
      if (!settled) {
        finish();
        reject(error);
      }
    });
    child.on("close", (code, signal) => {
      if (!settled) {
        finish();
        resolve({ exitCode: code ?? (signal === null ? 1 : 128), signal, timedOut, stdout, stderr });
      }
    });
  });

/** Runs a command that must succeed, and throws with the tail of its output otherwise. */
export async function runRequired(runner: ProcessRunner, invocation: ProcessInvocation): Promise<ProcessResult> {
  const result = await runner(invocation);
  if (result.exitCode !== 0 || result.timedOut) {
    const tail = `${result.stdout}\n${result.stderr}`.trim().split("\n").slice(-40).join("\n");
    throw new Error(
      `${invocation.command} ${invocation.args.join(" ")} ${result.timedOut ? "timed out" : `exited with ${String(result.exitCode)}`}:\n${tail}`,
    );
  }
  return result;
}
