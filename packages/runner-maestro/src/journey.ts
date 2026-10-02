// The TypeScript side of a Maestro journey. Maestro flows are YAML, and
// Stele's anchors must live in code, so each journey is a `test` call in a
// `.spec.ts` file that names its flow:
//
//   import { test } from "@jensvansteen/stele-runner-maestro/journey";
//
//   test("Favorites — save a product, see it listed, and remove it", { flow: "04-favorites" });
//
// with the scenario's verifies anchor in the comment directly above the call.
// `test` only declares: importing the file runs nothing. The runner imports it
// through `collectMaestroJourneys` and runs `<flows>/<flow>.yaml` for each
// journey, in declaration order. Titles are string literals so Stele can
// select them.
import { pathToFileURL } from "node:url";

export interface MaestroJourneySpec {
  /** The flow file in the group's flows folder, without `.yaml`. */
  flow: string;
  /** Values the flow reads as `${NAME}`, beside the runner's own. */
  env?: Readonly<Record<string, string>>;
}

export interface DeclaredMaestroJourney {
  title: string;
  flow: string;
  env: Readonly<Record<string, string>>;
}

const flowPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const envNamePattern = /^[A-Z][A-Z0-9_]*$/;

let collecting: DeclaredMaestroJourney[] | undefined;

/** Declares one journey: a title Stele selects, and the flow that proves it. */
export function test(title: string, spec: MaestroJourneySpec): void {
  if (title.trim().length === 0) {
    throw new Error("A Maestro journey needs a title");
  }
  if (!flowPattern.test(spec.flow)) {
    throw new Error(`Journey "${title}" names an invalid flow "${spec.flow}"`);
  }
  for (const [name, value] of Object.entries(spec.env ?? {})) {
    if (!envNamePattern.test(name) || typeof value !== "string") {
      throw new Error(`Journey "${title}" passes an invalid flow value ${name}`);
    }
  }
  collecting?.push({ title, flow: spec.flow, env: Object.freeze({ ...spec.env }) });
}

const collected = new Map<string, readonly DeclaredMaestroJourney[]>();

/**
 * The journeys a journey file declares, in order. Imports each file once per
 * process.
 *
 * @implements req.runnermaestro.35e9293ecf66
 */
export async function collectMaestroJourneys(file: string): Promise<readonly DeclaredMaestroJourney[]> {
  const known = collected.get(file);
  if (known !== undefined) {
    return known;
  }
  if (collecting !== undefined) {
    throw new Error("Maestro journeys are collected one file at a time");
  }
  const journeys: DeclaredMaestroJourney[] = [];
  collecting = journeys;
  try {
    await import(pathToFileURL(file).href);
  } finally {
    collecting = undefined;
  }
  if (journeys.length === 0) {
    throw new Error(`${file} declares no Maestro journey`);
  }
  const titles = new Set<string>();
  for (const journey of journeys) {
    if (titles.has(journey.title)) {
      throw new Error(`${file} declares the journey "${journey.title}" twice`);
    }
    titles.add(journey.title);
  }
  const frozen = Object.freeze(journeys);
  collected.set(file, frozen);
  return frozen;
}
