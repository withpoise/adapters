## Context

The Coloc pilot's Maestro path is the same Stele batch as its Playwright path (`stele-run.ts` with runner `maestro`), with a preparation outside the stack (`prepareMaestro`: the simulator lock and `ensureNativeBuild`) and a caller inside it (`run-maestro.mts` → `executeMaestro`). Its Coloc-specific parts are the app's identity and build, the `EXPO_PUBLIC_*` values, the API readiness probe, and the flow values.

## Goals / Non-Goals

**Goals:** the pilot's Maestro run as a package: journeys declared in TypeScript for Stele's anchors, one batch at a time on the machine's simulator, a native build cached on its real inputs, a bundle per environment, a fresh install, one recording per flow, and Stele's report.

**Non-Goals:** Android emulators; parallel simulators; parsing flows; running Maestro Cloud.

## Decisions

### 1. One lifecycle for both runners

The environment lifecycle moves from `@stele/runner-playwright` into `@stele/adapter-kit` (`runEnvironmentBatch`), with a preparation that runs before the environment and is released after it, and a tool command run inside it. The Playwright runner uses it unchanged in behavior; its tests and its Stele conformance run pass as before.

### 2. The package is also its own caller

Inside the environment the batch runs `stele-runner-maestro run …` with the selected file, titles, run folder, and report path; the native build reaches it as `STELE_MAESTRO_NATIVE_BUILD`. That keeps the wrapping command generic, as the pilot's `bootstrap:test … -- run-maestro.mts` did.

### 3. The build key is what a build depends on

The recipe, build commands, and product; the content of the configured native inputs; the app's block of a pnpm lockfile, so a change elsewhere in the monorepo does not rebuild; and the output of version commands (default `xcodebuild -version`). The pilot's hard-coded app, scheme, and prebuild become `app.build` commands.

### 4. The bundle carries the environment, and is checked

The pilot found Metro's cache embedding another stack's API address, so the bundle is exported afresh into a copy of the build, signed again with the kept entitlements, and refused unless every configured value is in it. Values come from the environment with `{env:NAME}`, which refuses an unset variable instead of exporting an empty address.

### 5. Replaceable Mac tools

`maestro`, `simctl`, and `codesign` are configurable commands with the usual defaults, which lets the conformance test run the whole batch on Linux with stand-ins, and lets a project point at its own wrappers.

## Risks / Trade-offs

- [The simulator lock is per machine, not per simulator] → As in the pilot, one mobile batch runs at a time; parallel simulators are a non-goal.
- [A readiness command is project-specific] → It is optional configuration (`app.ready`); the pilot's API probe is one `curl` in the README.

## Verification plan

Proposed, awaiting approval.

| Scenario | Level | Evidence ID | Placement | Rationale |
|---|---|---|---|---|
| Collect a file's journeys | unit | `scn.runnermaestro.8fa1d69ea048.unit` | `packages/runner-maestro/tests/journey.test.ts` | Importing temporary journey files in process. |
| Build once per key and prune older builds | unit | `scn.runnermaestro.b73e1f38c10c.unit` | `packages/runner-maestro/tests/build.test.ts` | A fake process runner stands in for the build and codesign; the cache is file-system logic. |
| Read the app's block of the lockfile | unit | `scn.runnermaestro.9cb4b0d24a7c.unit` | `packages/runner-maestro/tests/build.test.ts` | Pure text logic. |
| Run the journeys inside the environment after the build | unit | `scn.runnermaestro.015212d9636d.unit` | `packages/runner-maestro/tests/batch.test.ts` | The contract with the environment is the command and variables; a fake process runner records them. |
| Refuse a simulator another batch holds | unit | `scn.runnermaestro.e19236576843.unit` | `packages/runner-maestro/tests/batch.test.ts` | Lock logic over a temporary folder. |
| Select the journeys Stele names | unit | `scn.runnermaestro.08f0c02200b0.unit` | `packages/runner-maestro/tests/run.test.ts` | Fake device and process runner. |
| Refuse a bundle without the environment's values | unit | `scn.runnermaestro.c7b7cb41a5fc.unit` | `packages/runner-maestro/tests/run.test.ts` | Same. |
| Choose the simulator | unit | `scn.runnermaestro.c8ccd2c7cb32.unit` | `packages/runner-maestro/tests/device.test.ts` | Pure over a device listing. |
| Pass Stele's runner contract with Maestro journeys | integration | `scn.runnermaestro.7e7d59070cad.integration` | `packages/runner-maestro/tests/conformance.test.ts` | The risk is the contract with the real Stele across the outer and inner processes; stand-ins replace only the Mac tools. |
| Report each journey with its recording | unit | `scn.runnermaestro.5ae9f34d9ce6.unit` | `packages/runner-maestro/tests/run.test.ts` | Fake device and process runner; the report is read back with the kit. |
