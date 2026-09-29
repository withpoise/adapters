<!-- stele: spec v1 -->
## ADDED Requirements

### Requirement: Configure groups strictly
Verification-ID: req.runnerplaywright.ff6a52597297

The runner SHALL read `stele-runner-playwright.json`, given with `--config` or found from the batch's folder upwards, and SHALL refuse an unknown field, an empty group list, a group without a new lowercase `id` or without file globs, an environment with both `wrap` and `setup` or `teardown`, and any path that is absolute, naming the field.

#### Scenario: Reject a configuration it cannot run exactly
Verification-ID: scn.runnerplaywright.6f62f189365c

- **WHEN** the configuration has an unknown field, two groups with the same `id`, or an environment with both `wrap` and `setup`
- **THEN** the runner stops with an error that names the field

### Requirement: Run a batch in its group's environment
Verification-ID: req.runnerplaywright.76a3b13d1e18

For each batch the runner SHALL find the one group whose file globs include the file Stele's pattern names, by its path or its path with symbolic links resolved, and SHALL refuse a pattern that matches no group's file or files of several groups. It SHALL run the Playwright command with the group's Playwright configuration, the selected file, Stele's title pattern, the JSON reporter, and the output folder in the run's evidence folder `<artifacts>/<run id>/<group>/`, with `PLAYWRIGHT_JSON_OUTPUT_FILE` naming the report there. A wrapping environment command SHALL receive the Playwright command appended; otherwise the setup command SHALL run first, and the variables it wrote to `{runDir}/environment.json` SHALL reach Playwright.

#### Scenario: Map Stele's file pattern to its group
Verification-ID: scn.runnerplaywright.84313fa73033

- **WHEN** Stele's pattern names a file of the `admin` group, a file of no group, or matches files of two groups
- **THEN** the batch runs the `admin` group, and the other two are refused with the reason

#### Scenario: Run inside a wrapping environment
Verification-ID: scn.runnerplaywright.28d98f2cded1

- **WHEN** the group's environment is `wrap` with `{runId}` and `{retention}`
- **THEN** the wrapping command runs once with the run ID, `cleanup`, and the Playwright command appended, and Playwright's report is written in the run folder

#### Scenario: Give Playwright the variables the setup wrote
Verification-ID: scn.runnerplaywright.d5024f11702a

- **WHEN** the group's setup writes `{"E2E_APP_URL": "http://localhost:4100"}` to its run folder's `environment.json`
- **THEN** Playwright runs with `E2E_APP_URL`, and the teardown runs after it

### Requirement: Remove the environment unless a failed one is kept
Verification-ID: req.runnerplaywright.76e2ac678bb2

The runner SHALL run the teardown after every batch, passed or failed, and SHALL skip it after a failed batch when the retain variable is `1` or `true`, passing `retain-on-failure` to a wrapping command as `{retention}`.

#### Scenario: Keep a failed environment only when asked
Verification-ID: scn.runnerplaywright.d55e3708c9c0

- **WHEN** Playwright fails once without the retain variable and once with it set to `1`
- **THEN** the teardown runs the first time and not the second

### Requirement: Hand Stele the report
Verification-ID: req.runnerplaywright.9d4bb77393d4

The runner SHALL copy Playwright's report to `PLAYWRIGHT_JSON_OUTPUT_FILE`, write the run's steps to `run.json` in the evidence folder, and exit with Playwright's exit code, with the setup's when the environment did not start, which leaves Stele without a report, or with 130 when interrupted.

#### Scenario: Pass Stele's runner contract
Verification-ID: scn.runnerplaywright.e288adc8bf3d

- **WHEN** the pinned Stele runs `stele test` on its test runner fixture project with this runner as the command and Playwright answering with the contract's report
- **THEN** Stele stores exactly the contract's outcomes, reasons, and attachments

#### Scenario: Report an environment that did not start
Verification-ID: scn.runnerplaywright.a46678f4906b

- **WHEN** the setup exits with code 5
- **THEN** Playwright does not run, the teardown runs, the batch exits with 5, and Stele receives no report

#### Scenario: Stop when interrupted
Verification-ID: scn.runnerplaywright.1887d81ecc83

- **WHEN** the batch is interrupted while Playwright runs
- **THEN** it exits with code 130
