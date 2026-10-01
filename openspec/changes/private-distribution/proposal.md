## Why

Stele stays private. The adapters were named under an `@stele/` scope nobody owns and had no way to be installed outside this workspace: no registry, no release. Jens chose GitHub Packages under his own scope, which keeps the packages private to the people his account grants, and costs nothing beyond the repository. Core is renaming its package to `@jensvansteen/stele-spec` in parallel (core change `private-distribution`), so the adapters must follow.

## What Changes

- **BREAKING** Rename every published package from `@stele/<name>` to `@jensvansteen/stele-<name>`: `@jensvansteen/stele-adapter-kit`, `@jensvansteen/stele-runner-maestro`, `@jensvansteen/stele-runner-playwright`, `@jensvansteen/stele-web-capture`, `@jensvansteen/stele-ui-figma`, `@jensvansteen/stele-ui-paper`. Internal workspace dependencies, imports, tests, fixtures, READMEs, AGENTS.md, and CI filters follow. The private workspace tooling package becomes `@jensvansteen/stele-adapters-tooling`. Command names (`stele-ui-figma`, `stele-ui-paper`, `stele-runner-playwright`, `stele-runner-maestro`) do not change.
- Bind each public package to GitHub Packages: `publishConfig.registry` is `https://npm.pkg.github.com`, and `repository` names `jensvansteen/stele-adapters` and the package's directory. A pack builds the package first, so every tarball carries its `dist/`.
- Add a release: pushing a tag `v<version>` on a commit of `main` runs the full checks on the maintainer's Mac and publishes every public package at that version to GitHub Packages with the workflow's `GITHUB_TOKEN` (`packages: write`). A prerelease tag publishes under the dist-tag `next`, any other under `latest`. The release refuses a tag off `main` or one whose version a public package does not carry. Nothing is published to npmjs.
- Document consumer setup: the `.npmrc` scope and token lines, a classic personal access token with `read:packages` locally, and `GITHUB_TOKEN` with `packages: read` in CI.
- Let `stele-artifact.json` pin core under its new name `@jensvansteen/stele-spec` as well as the current `stele-spec`, and install, check, and read fixtures under whichever name the pin gives. The pin stays on rc.15 (`stele-spec`) until core releases under the new name.

## Capabilities

### New Capabilities

- `package-distribution`: The packages' names, their registry binding, the tag-driven release to GitHub Packages, the consumer setup, and the pinned core package's name.

### Modified Capabilities

None.

## Impact

- Every package manifest, the lockfile, every `@stele/` import in sources and tests, the READMEs, AGENTS.md, `.github/workflows/ci.yml` and `paper-live.yml` filters, `tooling/start-paper.sh`, and `tooling/pin.ts`/`install-stele.ts`.
- New `.github/workflows/release.yml` and `tooling/release.ts`. The release runs on the self-hosted `stele-mac` runner (no hosted macOS minutes) and needs the existing `STELE_RELEASE_TOKEN` secret for the pinned Stele; publishing uses only `GITHUB_TOKEN`.
- Consumers switch their dependency names and add an `.npmrc`. No package was ever published under `@stele/`, so no published name is abandoned.
- The plans of earlier, still active changes keep the `@stele/` names they were approved with; rewording their specifications would make their approvals stale for a name-only change.
