import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after } from "node:test";
import type { ProcessInvocation, ProcessResult, ProcessRunner } from "@jensvansteen/stele-adapter-kit";

/** A project in a new temporary folder, removed after the tests. */
export function project(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), "runner-playwright-"));
  after(() => {
    rmSync(root, { recursive: true, force: true });
  });
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return root;
}

/** A process runner that records each invocation and answers with `answer`. */
export function fakeRunner(answer: (invocation: ProcessInvocation) => Partial<ProcessResult>): {
  runner: ProcessRunner;
  calls: ProcessInvocation[];
} {
  const calls: ProcessInvocation[] = [];
  const runner: ProcessRunner = (invocation) => {
    calls.push(invocation);
    return Promise.resolve({ exitCode: 0, signal: null, timedOut: false, stdout: "", stderr: "", ...answer(invocation) });
  };
  return { runner, calls };
}

/** Go's regexp.QuoteMeta, which is how Stele escapes a file path. */
export function quoteMeta(value: string): string {
  return value.replace(/[\\.+*?()|[\]{}^$]/g, "\\$&");
}
