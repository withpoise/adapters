## Context

The Coloc pilot's three wrappers share one skeleton: read what Stele passes, run something in a disposable environment, and hand back a Playwright-shaped report or a UI result. This change lays the workspace and extracts that skeleton into `@stele/adapter-kit`; the runners and the Figma adapter are their own changes. Stele core publishes the contracts as fixtures (jensvansteen/stele#70); this repository pins that Stele and never imports core.

## Goals / Non-Goals

**Goals:** one place for what every adapter needs, taken from pilot-proven code; conformance with Stele's recorded contracts; the same pinned-Stele discipline as stele-ui and stele-languages.

**Non-Goals:** the runners and the Figma adapter (stele-adapters#2–#4); publishing to a registry; embedding into Stele releases, which never happens for these adapters.

## Decisions

### 1. A pnpm workspace of TypeScript run by Node 24

Packages are erasable TypeScript that Node 24 runs directly, so tests need no build; each package builds to `dist/` with `tsc` for publishing, and `publishConfig.exports` points consumers there. Workspace packages link by symbolic link, and Node strips types by the resolved path, outside `node_modules`.

### 2. The pinned Stele in `.stele/`

As in stele-languages: `stele-artifact.json` pins a commit until a release carries the contracts, the installer builds or downloads exactly that artifact into an ignored `.stele/`, and every Git call runs without inherited `GIT_` variables.

### 3. Conformance against the recorded contracts

The kit's conformance tests read `fixtures/test-runner/v1` and `fixtures/ui-adapter/v1` from the installed Stele: the invocation Stele made, the report it read and the outcomes it stored, and the UI requests; outputs the kit writes are validated with Ajv against Stele's schemas. Without the pinned Stele they are skipped with a message, and CI installs it.

### 4. What moved from the pilot, and what did not

Taken nearly verbatim: the process runner, argument parsing, run IDs and retention (the variable is now a parameter), the Playwright report reading, the simulator lock (now any resource), and the image judgement with its thresholds and tests. Written new: the Playwright-shaped report writer (generalized from the pilot's Maestro report), the UI contract types and media references. Nothing Coloc-specific (journey groups, bootstrap profiles, demo residents) is in the kit.

## Risks / Trade-offs

- [A pinned commit disappears after a squash merge] → The pin moves to the merged commit or a release when core merges.
- [Image comparison thresholds fit one pilot] → They are constants the adapters can override per member, as the pilot's mappings already do.

## Verification plan

Proposed, awaiting approval.

| Scenario | Level | Evidence ID | Placement | Rationale |
|---|---|---|---|---|
| Refuse a Stele that is not the pinned one | unit | `scn.adapterkit.b3243f6342ca.unit` | `tooling/tests/pin.test.ts` | Each refusal is a pure decision over the commit, status, digest, or receipt; creating repositories in tests is what jensvansteen/stele#53 warns against. |
| Read the invocation Stele recorded | unit | `scn.adapterkit.6d0028cfd3b1.unit` | `packages/adapter-kit/tests/conformance.test.ts` | Parsing Stele's recorded arguments is pure; the risk is the contract, which the recorded file carries. |
| Refuse an option it would not forward | unit | `scn.adapterkit.e00222e983cf.unit` | `packages/adapter-kit/tests/stele-arguments.test.ts` | Pure parsing. |
| Read Stele's canonical report as Stele does | unit | `scn.adapterkit.f5b9c2fb3af5.unit` | `packages/adapter-kit/tests/conformance.test.ts` | Compares the kit's reading of the recorded report with the outcomes Stele recorded from it. |
| Write a report that reads back | unit | `scn.adapterkit.892dc8e0dbc2.unit` | `packages/adapter-kit/tests/conformance.test.ts` | Pure round trip; the runners' own conformance runs Stele on such reports. |
| Read Stele's recorded requests and write valid outputs | unit | `scn.adapterkit.0c56c52ed4cc.unit` | `packages/adapter-kit/tests/conformance.test.ts` | Schema validation of recorded and produced documents in process. |
| Refuse a request it cannot answer | unit | `scn.adapterkit.1b93617ca5ae.unit` | `packages/adapter-kit/tests/ui-contract.test.ts` | Pure reading of temporary files. |
| Judge identical, recoloured, resized, and moved renders | unit | `scn.adapterkit.4b462baa61cc.unit` | `packages/adapter-kit/tests/image-compare.test.ts` | The pilot's judgement on synthetic images; no browser is needed to compare two PNGs. |
| Refuse a resource another batch holds | unit | `scn.adapterkit.9022de6a97c6.unit` | `packages/adapter-kit/tests/lock.test.ts` | File-system logic over a temporary folder. |
