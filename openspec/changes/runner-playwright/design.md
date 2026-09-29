## Context

The Coloc pilot's `stele-playwright.mts` → `stele-run.ts` → `run-group.ts` chain maps Stele's selection to a journey group, runs the group through `bootstrap:test` with its seeds, and copies the group's native Playwright report to the file Stele reads. Everything Coloc-specific in it (journey-group discovery, seed roots, bootstrap profiles, legacy checkouts, the evidence manifest) is either configuration or out of scope for a generic runner.

## Goals / Non-Goals

**Goals:** the pilot's lifecycle as a package: exact selection, one group per batch, a disposable environment, retention on failure, evidence per run, and Stele's report.

**Non-Goals:** journey catalogs and group discovery from TypeScript files (the configuration names the groups); running several groups in parallel (Stele runs one batch at a time); a Coloc-specific evidence manifest (`run.json` records what the runner knows).

## Decisions

### 1. Groups by globs in a JSON configuration

The pilot discovered groups from `journey-group.ts` modules; a generic runner cannot know a project's module layout, so groups are globs in `stele-runner-playwright.json`. The file is JSON so every project, TypeScript or not, can write it, and it is read strictly like Stele's own configuration.

### 2. Two environment shapes

`wrap` keeps the pilot's model, where one command owns the environment's whole lifetime and runs the caller (`bootstrap:test … -- <playwright command>`); retention is passed to it as `{retention}`. `setup` and `teardown` fit a plain `docker compose up`/`down`, and `setup` can hand discovered values (URLs, ports) to Playwright through `environment.json`, which the pilot did through its bootstrap state file.

### 3. Evidence in the run folder, report handed to Stele

Playwright's report and outputs go to `<artifacts>/<run id>/<group>/`, and the report is copied to Stele's `PLAYWRIGHT_JSON_OUTPUT_FILE`, as the pilot did, so attachment paths in the report point at the kept evidence, which Stele records relative to the project. Stele's own report variable is never passed to Playwright.

### 4. Exit codes as Stele reads them

Playwright's exit code passes through; a setup failure exits with the setup's code and leaves Stele without a report, which Stele records as an incomplete batch; an interrupt exits with 130.

## Risks / Trade-offs

- [A setup command that never writes environment.json] → Playwright then gets only the group's `env`; nothing is guessed.
- [Kept environments block the next batch] → Retention is off by default and only applies to failed batches, as in the pilot.

## Verification plan

Proposed, awaiting approval.

| Scenario | Level | Evidence ID | Placement | Rationale |
|---|---|---|---|---|
| Reject a configuration it cannot run exactly | unit | `scn.runnerplaywright.6f62f189365c.unit` | `packages/runner-playwright/tests/config.test.ts` | Pure reading. |
| Map Stele's file pattern to its group | unit | `scn.runnerplaywright.84313fa73033.unit` | `packages/runner-playwright/tests/batch.test.ts` | Globbing over a temporary project. |
| Run inside a wrapping environment | unit | `scn.runnerplaywright.28d98f2cded1.unit` | `packages/runner-playwright/tests/batch.test.ts` | The contract with the environment is the command and variables; a fake process runner records them. |
| Give Playwright the variables the setup wrote | unit | `scn.runnerplaywright.d5024f11702a.unit` | `packages/runner-playwright/tests/batch.test.ts` | Same, with a setup that writes `environment.json`. |
| Keep a failed environment only when asked | unit | `scn.runnerplaywright.d55e3708c9c0.unit` | `packages/runner-playwright/tests/batch.test.ts` | Same. |
| Pass Stele's runner contract | integration | `scn.runnerplaywright.e288adc8bf3d.integration` | `packages/runner-playwright/tests/conformance.test.ts` | The risk is the contract with the real Stele: its arguments, report reading, and stored outcomes; the pinned Stele runs `stele test` on its fixture project. |
| Report an environment that did not start | unit | `scn.runnerplaywright.a46678f4906b.unit` | `packages/runner-playwright/tests/batch.test.ts` | Fake process runner. |
| Stop when interrupted | unit | `scn.runnerplaywright.1887d81ecc83.unit` | `packages/runner-playwright/tests/batch.test.ts` | Fake process runner and an abort signal. |
