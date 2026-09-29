#!/usr/bin/env node
// stele-runner-playwright: the command of a Stele `playwright` runner entry.
//   "command": ["npx", "stele-runner-playwright", "--config", "e2e/stele-runner-playwright.json"]
// Stele appends the file pattern, --grep, and --reporter=json.
import { existsSync } from "node:fs";
import { runBatch } from "./batch.ts";
import { findRunnerConfig, loadRunnerConfig } from "./config.ts";

async function main(argv: string[]): Promise<number> {
  let rest = argv;
  let configFile: string | undefined;
  if (rest[0] === "--config") {
    configFile = rest[1];
    rest = rest.slice(2);
  }
  const config = loadRunnerConfig(configFile ?? findRunnerConfig(process.cwd(), existsSync));
  const controller = new AbortController();
  const abort = (): void => {
    controller.abort();
  };
  process.once("SIGINT", abort);
  process.once("SIGTERM", abort);
  try {
    return (await runBatch({ argv: rest, config, signal: controller.signal })).exitCode;
  } finally {
    process.off("SIGINT", abort);
    process.off("SIGTERM", abort);
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`stele-runner-playwright: ${(error as Error).message}\n`);
  process.exitCode = 2;
}
