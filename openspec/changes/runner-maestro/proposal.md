## Why

The Coloc pilot runs React Native journeys with Maestro on the iOS simulator and reports them to Stele as Playwright batches: a simulator lock, a native build cached on its inputs, a bundle exported per stack, a fresh install, a recording per flow, and a Playwright-shaped report (jensvansteen/stele#60). Every React Native project using Stele would rebuild this; the app-specific parts are configuration.

## What Changes

- Add `@stele/runner-maestro`: journeys declared with `test(title, { flow })` in `.spec.ts` files; the command `stele-runner-maestro` that takes the simulator lock and the cached native build before the environment starts, and inside it exports and checks the bundle, installs afresh, waits until ready, runs each selected flow recorded, and writes a Playwright-shaped report with the recordings.
- Move the environment lifecycle of `@stele/runner-playwright` into `@stele/adapter-kit`, with a preparation step and a tool command, so both runners share it.
- Prove it by running the pinned Stele's `stele test` on a project with Maestro journeys and stand-ins for the Mac tools.

## Capabilities

### New Capabilities

- `runner-maestro`: Running Maestro journeys on the iOS simulator for Stele.

### Modified Capabilities

None; `runner-playwright` keeps its behavior on the shared lifecycle.

## Impact

- New package `@stele/runner-maestro`; `@stele/adapter-kit` gains the shared batch lifecycle; `@stele/runner-playwright` uses it.
