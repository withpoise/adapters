## Why

Every project with a disposable test stack, a React Native simulator, or a design tool writes its own wrappers around Stele's runner and UI adapter contracts; the Coloc pilot wrote three (jensvansteen/stele#60). `stele-adapters` turns them into reusable packages. They share the same pieces: reading what Stele passes a runner, reading and writing Playwright-shaped reports, the UI adapter contract and its media, image comparison, processes, and a machine lock. They must prove themselves against the contracts Stele publishes, never against core sources.

## What Changes

- Set up `stele-adapters` as one pnpm workspace of separate packages, with `stele-artifact.json` pinning the Stele that publishes the contracts (`fixtures/test-runner/v1`, `fixtures/ui-adapter/v1`) and `tooling/install-stele.ts` installing exactly that artifact into `.stele/`.
- Add `@stele/adapter-kit` with the shared pieces, taken from the Coloc pilot where it had them: Stele's runner arguments and variables, run IDs and retention, Playwright report reading and a Playwright-shaped report writer, the UI adapter contract types, request reading and media references, the pilot's image judgement, a process runner, and a machine resource lock.
- Test the kit against Stele's canonical fixtures: the recorded runner invocation and Playwright report, the recorded UI requests, and outputs validated against Stele's JSON Schemas.
- CI on macOS and Linux; OpenSpec and Stele self-verification.

## Capabilities

### New Capabilities

- `adapter-kit`: The workspace's pinned Stele and the shared adapter kit.

### Modified Capabilities

None.

## Impact

- New repository tooling and the package `@stele/adapter-kit` (private until release) with `pixelmatch` and `pngjs`.
- CI needs the repository secret `STELE_RELEASE_TOKEN` (read-only Contents on `jensvansteen/stele`) to build the pinned commit.
