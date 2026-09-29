import assert from "node:assert/strict";
import { test } from "node:test";
import { runProcess, runRequired } from "../src/index.ts";

test("captures output and the exit code", async () => {
  const seen: string[] = [];
  const result = await runProcess({
    command: process.execPath,
    args: ["-e", "process.stdout.write('out'); process.stderr.write('err'); process.exit(4)"],
    cwd: process.cwd(),
    onOutput: (text, stream) => seen.push(`${stream}:${text}`),
  });
  assert.deepEqual([result.exitCode, result.stdout, result.stderr, result.timedOut], [4, "out", "err", false]);
  assert.deepEqual(seen.sort(), ["stderr:err", "stdout:out"]);
});

test("stops a process after its timeout or when aborted", async () => {
  const timed = await runProcess({ command: process.execPath, args: ["-e", "setTimeout(() => {}, 60000)"], cwd: process.cwd(), timeoutMs: 200 });
  assert.equal(timed.timedOut, true);
  const controller = new AbortController();
  const running = runProcess({ command: process.execPath, args: ["-e", "setTimeout(() => {}, 60000)"], cwd: process.cwd(), signal: controller.signal });
  controller.abort();
  assert.equal((await running).signal, "SIGTERM");
});

test("rejects a command that cannot start, and a required one that fails", async () => {
  await assert.rejects(runProcess({ command: "/nonexistent/program", args: [], cwd: process.cwd() }));
  await assert.rejects(
    runRequired(runProcess, { command: process.execPath, args: ["-e", "console.log('why'); process.exit(2)"], cwd: process.cwd() }),
    /exited with 2:\nwhy/,
  );
});
