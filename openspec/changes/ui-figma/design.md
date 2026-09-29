## Context

The Coloc pilot's `e2e/tooling/stele-ui/` is a complete Stele UI adapter: `figma.ts` (a cached REST client), `mapping.ts` (component and screen mappings), `render.ts` (Storybook and running-app capture with Playwright), `compare.ts` (the judgement), `adapter.ts` (discover, capture, exit codes), and `audit.mts`. The judgement moved into `@stele/adapter-kit` with the bootstrap; this change takes the rest.

## Goals / Non-Goals

**Goals:** the pilot's adapter as a package: pinned design versions, discovery from mappings with position-independent digests, component and screen capture, the pilot's judgement with configurable tolerances, exit 3 for an unavailable provider, and the audit.

**Non-Goals:** flows and recordings (the pilot captures renders only); design tokens (Figma's Variables API needs an Enterprise plan); other design providers; native app capture.

## Decisions

### 1. What stays project-owned

Mappings (which Figma node matches which story or route), service addresses, the sign-in, overlays to hide, and loading placeholders are the project's: mappings are files the scope's entrypoint names, the rest is `stele-ui-figma.json`. The pilot's demo resident and Better Auth sign-in become an optional `user` and a configurable `signIn` POST with the password from a variable, so no credential is ever in a file.

### 2. The digest pins the design

As in the pilot, a scope's design digest is the SHA-256 of its locator, and the locator must pin a `version-id`: the design Stele approved cannot move under it, and moving the pin is a deliberate change that makes the approval stale. Member source digests ignore a frame's position on its page.

### 3. Playwright only when capturing

The renderer loads `playwright` on the first capture, so discovery, tests, and projects that only audit designs need no browser; `playwright` is an optional peer dependency.

### 4. A replaceable Figma address

`FIGMA_API_URL` replaces Figma's address, for a proxy, and lets the conformance test serve a fake Figma API to the real pinned Stele; the token is only ever a request header.

## Risks / Trade-offs

- [Screens with real data never equal placeholder designs] → As the pilot found, screens rarely match; their captures are the evidence a reviewer grades, and tolerances are per member.
- [Figma rate limits] → The client retries 429 with Retry-After and caches pinned versions on disk, as the pilot did.

## Verification plan

Proposed, awaiting approval.

| Scenario | Level | Evidence ID | Placement | Rationale |
|---|---|---|---|---|
| Refuse an unpinned or forged locator | unit | `scn.uifigma.02a717ad530f.unit` | `packages/ui-figma/tests/adapter.test.ts` | Pure over the request, with fakes. |
| Write one member per mapping entry | unit | `scn.uifigma.146111ca1682.unit` | `packages/ui-figma/tests/adapter.test.ts` | A fake Figma client; the inventory is file output. |
| Digest a member position-independently | unit | `scn.uifigma.3b0a9cd56f28.unit` | `packages/ui-figma/tests/figma.test.ts` | Pure over node documents. |
| Discover through Stele | integration | `scn.uifigma.dddf965f3445.integration` | `packages/ui-figma/tests/conformance.test.ts` | The risk is the contract with the real Stele: its request, provider allowlist, and inventory validation; a fake Figma API serves the nodes. |
| Judge stories and screens | unit | `scn.uifigma.1747d794a359.unit` | `packages/ui-figma/tests/adapter.test.ts` | Fakes render fixed images; the judgement is the kit's. |
| Write results that match Stele's schemas | unit | `scn.uifigma.5ab72291ea73.unit` | `packages/ui-figma/tests/conformance.test.ts` | Schema validation in process against the pinned Stele's schemas. |
| Exit 3 without a token or a service | unit | `scn.uifigma.9ae3a6ff0875.unit` | `packages/ui-figma/tests/adapter.test.ts` | Environment-driven; an unreachable local port stands for a missing Storybook. |
