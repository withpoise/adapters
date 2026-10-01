#!/usr/bin/env node
// stele-runner-maestro: the command of a Stele `playwright` runner entry for
// Maestro journeys, and, as `stele-runner-maestro run …`, the run inside a
// group's environment.
//   "command": ["npx", "stele-runner-maestro", "--config", "e2e/stele-runner-maestro.json"]
import { existsSync } from "node:fs";
import path from "node:path";
import { runProcess } from "@jensvansteen/stele-adapter-kit";
import { nativeBuildVariable, runMaestroBatch } from "./batch.ts";
import { nativeBuildAt } from "./build.ts";
import { findMaestroConfig, loadMaestroConfig } from "./config.ts";
import { simctlDevice } from "./device.ts";
import { runJourneys } from "./run.ts";

function option(argv: readonly string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}

function required(argv: readonly string[], name: string): string {
  const value = option(argv, name);
  if (value === undefined || value.startsWith("--")) {
    throw new Error(`${name} requires a value`);
  }
  return value;
}

async function inner(argv: readonly string[]): Promise<number> {
  const configFile = required(argv, "--config");
  const config = loadMaestroConfig(configFile);
  const groupId = required(argv, "--group");
  const group = config.groups.find((candidate) => candidate.id === groupId);
  if (group === undefined) {
    throw new Error(`Unknown group "${groupId}"`);
  }
  const buildDirectory = process.env[nativeBuildVariable];
  if (buildDirectory === undefined) {
    throw new Error(`${nativeBuildVariable} is not set; run the batch through stele-runner-maestro`);
  }
  const grep = option(argv, "--grep");
  return runJourneys({
    config,
    group,
    file: path.resolve(required(argv, "--file")),
    ...(grep === undefined ? {} : { grep }),
    runDir: path.resolve(required(argv, "--run-dir")),
    report: path.resolve(required(argv, "--report")),
    build: nativeBuildAt(buildDirectory, config.tool.app.product),
    device: simctlDevice({ simctl: config.tool.simctl, name: config.tool.simulator.name, runner: runProcess, environment: process.env, cwd: config.directory }),
  });
}

async function outer(argv: string[]): Promise<number> {
  let rest = argv;
  let configFile: string | undefined;
  if (rest[0] === "--config") {
    configFile = rest[1];
    rest = rest.slice(2);
  }
  const file = path.resolve(configFile ?? findMaestroConfig(process.cwd(), existsSync));
  const controller = new AbortController();
  const abort = (): void => {
    controller.abort();
  };
  process.once("SIGINT", abort);
  process.once("SIGTERM", abort);
  try {
    return (await runMaestroBatch({ argv: rest, configFile: file, config: loadMaestroConfig(file), signal: controller.signal })).exitCode;
  } finally {
    process.off("SIGINT", abort);
    process.off("SIGTERM", abort);
  }
}

try {
  const argv = process.argv.slice(2);
  process.exitCode = argv[0] === "run" ? await inner(argv.slice(1)) : await outer(argv);
} catch (error) {
  process.stderr.write(`stele-runner-maestro: ${(error as Error).message}\n`);
  process.exitCode = 2;
}
