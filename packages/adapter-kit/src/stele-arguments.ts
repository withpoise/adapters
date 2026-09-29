// What Stele passes a Playwright-shaped runner command: it appends
// `'<file pattern>' --grep '<title pattern>' --reporter=json`, sets
// PLAYWRIGHT_JSON_OUTPUT_FILE to the report it reads, and STELE_TEST_FILE and
// STELE_TEST_NAMES to the repository-relative file and its exact selectors.
// See fixtures/test-runner/v1 in the Stele package.

export interface SteleArguments {
  /** A regular expression that matches the absolute path of exactly one test file. */
  filePattern: string;
  /** The title pattern for Playwright's `--grep`; absent runs every test in the file. */
  grep?: string;
}

/**
 * Reads the arguments Stele appends to a `playwright` runner command. Any
 * other option is refused: dropping one silently would run another selection
 * than the one Stele records evidence for.
 *
 * @implements req.adapterkit.9b47be8f09d1
 */
export function parseSteleArguments(argv: readonly string[]): SteleArguments {
  const files: string[] = [];
  let grep: string | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? "";
    if (argument === "--grep" || argument === "-g") {
      const value = argv[index + 1];
      if (value === undefined) {
        throw new Error(`${argument} requires a value`);
      }
      grep = value;
      index += 1;
    } else if (argument.startsWith("--grep=")) {
      grep = argument.slice("--grep=".length);
    } else if (argument === "--reporter=json") {
      // The runner writes the JSON report Stele reads itself.
    } else if (argument === "--reporter") {
      if (argv[index + 1] !== "json") {
        throw new Error("Only --reporter json is supported");
      }
      index += 1;
    } else if (argument.startsWith("-")) {
      throw new Error(`Unsupported runner option from Stele: ${argument}`);
    } else {
      files.push(argument);
    }
  }
  const [file] = files;
  if (files.length !== 1 || file === undefined) {
    throw new Error(`Expected exactly one test file pattern from Stele, got ${String(files.length)}`);
  }
  return grep === undefined ? { filePattern: file } : { filePattern: file, grep };
}

/** Whether Stele's file pattern names a file, by its path or its path with symbolic links resolved. */
export function matchesFilePattern(pattern: string, absolute: string, resolved: string = absolute): boolean {
  const expression = new RegExp(pattern);
  return expression.test(absolute) || expression.test(resolved);
}

/** The exact selectors Stele sent in STELE_TEST_NAMES, or undefined when it sent none. */
export function steleTestNames(environment: Readonly<Record<string, string | undefined>>): string[] | undefined {
  const value = environment["STELE_TEST_NAMES"];
  if (value === undefined || value === "") {
    return undefined;
  }
  const names: unknown = JSON.parse(value);
  if (!Array.isArray(names) || !names.every((name) => typeof name === "string")) {
    throw new Error("STELE_TEST_NAMES must be a JSON array of strings");
  }
  return names as string[];
}

/**
 * A run ID that names the tool and the group, so an artifacts folder shows at
 * a glance which runs Stele started: at most `limit` lowercase letters,
 * digits, `_`, and `-`.
 */
export function steleRunId(group: string, now: Date, suffix: string, limit = 63): string {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "")
    .toLowerCase();
  const tail = `-${stamp}-${suffix.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
  const head = `stele-${group.toLowerCase().replace(/[^a-z0-9_-]/g, "-")}`;
  const id = head.slice(0, Math.max(1, limit - tail.length)) + tail;
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(id) || id.length > limit) {
    throw new Error(`Invalid run ID ${id}`);
  }
  return id;
}

export type Retention = "cleanup" | "retain-on-failure";

/**
 * What happens to a disposable environment after a batch. Stele runs one
 * batch after another, so a kept environment would hold resources the next
 * batch needs: the default removes it whatever the outcome. `1` or `true` in
 * the variable keeps a failed one for inspection.
 */
export function retentionFrom(environment: Readonly<Record<string, string | undefined>>, variable: string): Retention {
  const value = environment[variable]?.trim().toLowerCase();
  if (value === undefined || value === "" || value === "0" || value === "false") {
    return "cleanup";
  }
  if (value === "1" || value === "true") {
    return "retain-on-failure";
  }
  throw new Error(`${variable} must be 1 or 0, got ${environment[variable] ?? ""}`);
}
