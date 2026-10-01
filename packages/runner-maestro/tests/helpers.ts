import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after } from "node:test";
import type { ProcessInvocation, ProcessResult, ProcessRunner } from "@jensvansteen/stele-adapter-kit";

export const journeyModule = path.resolve(import.meta.dirname, "..", "src", "journey.ts");

export function project(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), "runner-maestro-"));
  after(() => {
    rmSync(root, { recursive: true, force: true });
  });
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return root;
}

export function fakeRunner(answer: (invocation: ProcessInvocation) => Partial<ProcessResult>): {
  runner: ProcessRunner;
  calls: ProcessInvocation[];
} {
  const calls: ProcessInvocation[] = [];
  return {
    calls,
    runner: (invocation) => {
      calls.push(invocation);
      return Promise.resolve({ exitCode: 0, signal: null, timedOut: false, stdout: "", stderr: "", ...answer(invocation) });
    },
  };
}

export const app = {
  id: "com.example.app",
  root: "app",
  build: [["build-app"]],
  product: "build/Example.app",
  nativeInputs: ["app.config.ts"],
  versionCommands: [["xcodebuild", "-version"]],
};
