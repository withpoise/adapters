// Playwright's JSON report: reading the tests it lists, and writing a report
// of the same shape for a runner that is not Playwright, such as Maestro, so
// Stele reads its outcomes and attachments like a Playwright run's. See
// report.schema.json in fixtures/test-runner/v1 of the Stele package.

export interface PlaywrightAttachment {
  name: string;
  contentType: string;
  path?: string;
  body?: string;
}

export interface PlaywrightResult {
  status?: string;
  duration?: number;
  startTime?: string;
  errors?: { message: string }[];
  attachments?: PlaywrightAttachment[];
  [key: string]: unknown;
}

export interface PlaywrightTest {
  status?: string;
  projectName?: string;
  results?: PlaywrightResult[];
  [key: string]: unknown;
}

export interface PlaywrightSpec {
  title?: string;
  tests?: PlaywrightTest[];
  [key: string]: unknown;
}

export interface PlaywrightSuite {
  title?: string;
  file?: string;
  specs?: PlaywrightSpec[];
  suites?: PlaywrightSuite[];
  [key: string]: unknown;
}

export interface PlaywrightReport {
  suites?: PlaywrightSuite[];
  errors?: { message: string }[];
  [key: string]: unknown;
}

export type ReportedStatus = "passed" | "failed" | "skipped" | "flaky";

export interface ReportedTest {
  /** The suite titles and the spec title, the file's title included. */
  titlePath: string[];
  project: string;
  status: ReportedStatus;
  attempts: number;
  attachments: PlaywrightAttachment[];
}

/** A test's status: `flaky` when it failed and then passed, `failed` for anything unexpected. */
export function reportedStatus(test: PlaywrightTest): ReportedStatus {
  const results = test.results ?? [];
  const first = results[0]?.status;
  if (results.length > 1 && results.at(-1)?.status === "passed" && first !== "passed") {
    return "flaky";
  }
  switch (test.status) {
    case "expected":
      return "passed";
    case "skipped":
      return "skipped";
    case "flaky":
      return "flaky";
    default:
      return "failed";
  }
}

/**
 * Every test of a report, in every project, with its title path and attachments.
 *
 * @implements req.adapterkit.13228bc05116 Read a report as Stele does
 */
export function reportTests(report: PlaywrightReport): ReportedTest[] {
  const tests: ReportedTest[] = [];
  const visit = (suite: PlaywrightSuite, parents: string[]): void => {
    const titles = suite.title === undefined || suite.title === "" ? parents : [...parents, suite.title];
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        tests.push({
          titlePath: spec.title === undefined ? titles : [...titles, spec.title],
          project: test.projectName ?? "",
          status: reportedStatus(test),
          attempts: test.results?.length ?? 0,
          attachments: (test.results ?? []).flatMap((result) => result.attachments ?? []),
        });
      }
    }
    for (const child of suite.suites ?? []) {
      visit(child, titles);
    }
  };
  for (const suite of report.suites ?? []) {
    visit(suite, []);
  }
  return tests;
}

/** Whether the report ended without an error other than finding no test, as Stele judges it. */
export function reportCompleted(report: PlaywrightReport): boolean {
  return (report.errors ?? []).every((error) => error.message.startsWith("Error: No tests found"));
}

export interface ShapedOutcome {
  /** The test file, relative to `rootDir`. */
  file: string;
  title: string;
  status: "passed" | "failed";
  startTime: string;
  durationMs: number;
  error?: string;
  /** 1-based line of the test in its file, 0 when unknown. */
  line?: number;
  attachments: PlaywrightAttachment[];
}

/**
 * A Playwright-shaped JSON report of outcomes of another runner: one file
 * suite per test file, one spec per test, in one project. A run that could not
 * start reports that as a top-level error, which makes Stele treat the batch
 * as incomplete.
 *
 * @implements req.adapterkit.13228bc05116 Write a report of another runner
 */
export function shapedReport(options: {
  rootDir: string;
  project: string;
  outcomes: readonly ShapedOutcome[];
  startedAt: Date;
  finishedAt: Date;
  errors?: readonly string[];
}): PlaywrightReport {
  const files = [...new Set(options.outcomes.map((outcome) => outcome.file))];
  const count = (status: ShapedOutcome["status"]): number =>
    options.outcomes.filter((outcome) => outcome.status === status).length;
  return {
    config: { rootDir: options.rootDir, projects: [{ id: options.project, name: options.project, testDir: options.rootDir }] },
    suites: files.map((file) => ({
      title: file,
      file,
      line: 0,
      column: 0,
      specs: options.outcomes
        .filter((outcome) => outcome.file === file)
        .map((outcome) => ({
          title: outcome.title,
          ok: outcome.status === "passed",
          tags: [],
          id: `${file}:${outcome.title}`,
          file,
          line: outcome.line ?? 0,
          column: 1,
          tests: [
            {
              annotations: [],
              expectedStatus: "passed",
              projectId: options.project,
              projectName: options.project,
              status: outcome.status === "passed" ? "expected" : "unexpected",
              results: [
                {
                  workerIndex: 0,
                  parallelIndex: 0,
                  status: outcome.status,
                  duration: outcome.durationMs,
                  errors: outcome.error === undefined ? [] : [{ message: outcome.error }],
                  retry: 0,
                  startTime: outcome.startTime,
                  annotations: [],
                  attachments: outcome.attachments,
                },
              ],
            },
          ],
        })),
    })),
    errors: (options.errors ?? []).map((message) => ({ message })),
    stats: {
      startTime: options.startedAt.toISOString(),
      duration: options.finishedAt.getTime() - options.startedAt.getTime(),
      expected: count("passed"),
      skipped: 0,
      unexpected: count("failed"),
      flaky: 0,
    },
  };
}
