<!-- stele: spec v1 -->
## ADDED Requirements

### Requirement: Declare Maestro journeys for Stele
Verification-ID: req.runnermaestro.35e9293ecf66

A journey SHALL be a `test(title, { flow, env })` call in a `.spec.ts` file, which only declares when the runner imports the file. A journey SHALL have a non-empty title, a lowercase kebab-case flow, and uppercase flow value names; a file SHALL declare at least one journey and no title twice.

#### Scenario: Collect a file's journeys
Verification-ID: scn.runnermaestro.8fa1d69ea048

- **WHEN** a file declares two journeys, another declares one title twice, and a third declares none
- **THEN** the first yields both journeys in order, and the other two are refused with the reason

### Requirement: Cache the native build on its inputs
Verification-ID: req.runnermaestro.d03fefb92969

The runner SHALL key the app's simulator build on the recipe, the build commands and product, the content of the configured native inputs, the app's block of the lockfile, and the output of the version commands, independent of the order they are read in; it SHALL build only when no build of the key is cached, keep the entitlements beside the build, and remove all but the newest cached builds.

#### Scenario: Build once per key and prune older builds
Verification-ID: scn.runnermaestro.b73e1f38c10c

- **WHEN** a batch finds no cached build, a second batch has the same inputs, and older builds lie in the cache
- **THEN** the first batch builds and caches the app with its entitlements, the second reuses it, and only the newest older build is kept

#### Scenario: Read the app's block of the lockfile
Verification-ID: scn.runnermaestro.9cb4b0d24a7c

- **WHEN** the lockfile has blocks for two importers
- **THEN** only the app's block is part of the key, and a missing importer is refused

### Requirement: Take the simulator and the build before the environment
Verification-ID: req.runnermaestro.e7deab2caf6d

Before the group's environment starts, the batch SHALL take the machine's simulator lock and the cached native build, and SHALL release the lock after the batch; a simulator held by a live batch SHALL fail the batch without starting the environment. Inside the environment it SHALL run the runner's own journey run with the native build.

#### Scenario: Run the journeys inside the environment after the build
Verification-ID: scn.runnermaestro.015212d9636d

- **WHEN** a group's environment is a wrapping command
- **THEN** the wrapping command runs this package's journey run with the selected file and titles and the native build

#### Scenario: Refuse a simulator another batch holds
Verification-ID: scn.runnermaestro.e19236576843

- **WHEN** a live process holds the simulator lock
- **THEN** the batch exits with code 1 and runs no command

### Requirement: Run the selected journeys recorded
Verification-ID: req.runnermaestro.998abf9b3a5d

Inside the environment the runner SHALL select the file's journeys whose grep subject, the project `ios-simulator`, the file, and the title joined by spaces, matches Stele's title pattern, SHALL export the bundle into a copy of the build with the configured values and refuse a bundle that lacks one, sign the copy again, install it afresh on the chosen simulator, run each journey's flow with the configured flow values while recording, and SHALL attach the recording and the flow's screenshots, and on a failure the debug screenshots and Maestro's JUnit failure message.

#### Scenario: Select the journeys Stele names
Verification-ID: scn.runnermaestro.08f0c02200b0

- **WHEN** Stele's title pattern names one of a file's two journeys
- **THEN** only its flow runs

#### Scenario: Refuse a bundle without the environment's values
Verification-ID: scn.runnermaestro.c7b7cb41a5fc

- **WHEN** the exported bundle does not carry the environment's API address
- **THEN** no flow runs and the report names the missing value

#### Scenario: Choose the simulator
Verification-ID: scn.runnermaestro.c8ccd2c7cb32

- **WHEN** `SIMULATOR_UDID` is set, or not, with a booted simulator or only the configured model
- **THEN** the runner uses that UDID, else the booted iOS simulator, else the named one

### Requirement: Report Maestro journeys as Playwright does
Verification-ID: req.runnermaestro.38087d43cee7

The runner SHALL write a Playwright-shaped report: one file suite per journey file, one spec per journey in the `ios-simulator` project, with its line, status, error, and attachments, and setup errors as report errors, and SHALL exit with 1 when any journey failed or the run could not start.

#### Scenario: Pass Stele's runner contract with Maestro journeys
Verification-ID: scn.runnermaestro.7e7d59070cad

- **WHEN** the pinned Stele runs `stele test` on a project with a passing and a failing Maestro journey
- **THEN** Stele stores the first as passed with its recording and the second as failed

#### Scenario: Report each journey with its recording
Verification-ID: scn.runnermaestro.5ae9f34d9ce6

- **WHEN** one of two flows fails with a JUnit failure
- **THEN** the report lists both journeys with their recordings, the failure message, and their lines
