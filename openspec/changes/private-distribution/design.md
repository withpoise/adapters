## Context

See proposal.md for why. Today:

- Six packages under `packages/` are named `@stele/<directory>`, all at `0.1.0`, none private, none ever published. Their `publishConfig` already swaps `exports` and `bin` to `dist/`; `pnpm build` emits `dist/`, but nothing builds it before a pack, so a pack today holds only `package.json`, `README.md`, and `LICENSE`.
- `tooling/` is the private `@stele/adapters-tooling`.
- There is no release: no tags, no GitHub releases, no release workflow. CI (`ci.yml`) runs on the self-hosted `stele-mac` runner for pull requests and adds `ubuntu-latest` after a merge. Core's own release (`jensvansteen/stele` `release.yml`) runs on a pushed `v*` tag, requires the tagged commit to be on `main` and the package version to equal the tag, and publishes a prerelease under `next`.
- The adapters do not depend or peer on core's npm package. They install core's release tarball into `.stele/` (`tooling/install-stele.ts`), and four conformance test helpers read `.stele/node_modules/stele-spec/fixtures`. `tooling/pin.ts` accepts only `"package": "stele-spec"`.
- pnpm 11 reads `NPM_CONFIG_USERCONFIG`, rewrites `workspace:*` to the exact version on pack, and applies `publishConfig` overrides to the packed manifest (checked on `runner-maestro`).

## Goals / Non-Goals

**Goals:**

- One private registry, one scope, one version tag that publishes everything.
- A pack that is installable as it stands.
- Accept core's new name without waiting for its release.

**Non-Goals:**

- Publishing, tagging, or bumping versions in this change. The first release is a maintainer's tag.
- A GitHub release with assets: no consumer reads one.
- Independent package versions. All public packages move in lockstep with the tag.
- Rewording the specifications of earlier active changes that name `@stele/` packages.

## Decisions

1. **Names: `@jensvansteen/stele-<directory>`.** GitHub Packages requires the scope to be the owning account. The `stele-` prefix keeps the packages recognisable next to anything else under the scope, and deriving the name from the directory makes the rule checkable. Command names stay (`stele-ui-paper` and friends) because projects already name them in `stele.config.json`. The private tooling package is renamed too, so no `@stele/` name remains to confuse a search.
2. **Registry binding in each manifest, not a repository `.npmrc`.** `publishConfig.registry` makes a stray `pnpm publish` go to GitHub Packages, never to npmjs. `repository` with `directory` links each package to this repository on GitHub, so it inherits the repository's private visibility and access. A committed `.npmrc` would also redirect installs of the scope, which the workspace does not need.
3. **Build on pack.** Each public package gets `prepack: tsc -p tsconfig.build.json`, so `pnpm pack` and `pnpm publish` always ship a current `dist/`. Alternative: build once in the workflow. Rejected because a local `pnpm pack` would then still produce an empty package.
4. **Release trigger: a pushed `v<version>` tag on `main`, as core does.** Lockstep versions make one tag mean one release. `tooling/release.ts --tag <tag>` reads every public manifest, refuses a malformed tag or any package at another version (naming each one), and prints the dist-tag: `next` when the version has a prerelease part, `latest` otherwise. It is pure over the manifests, so it is unit-tested; the workflow only calls it.
5. **Where the release runs: the self-hosted `stele-mac` runner.** It already runs the full gate (`self-verify` needs it for `stele check --all`), costs no minutes, and hosted macOS runners are out of budget. Steps: checkout with history, refuse a commit not on `main`, set up pnpm/Node (with `registry-url: https://npm.pkg.github.com` and `scope: @jensvansteen`, which writes an `.npmrc` under the runner's temporary directory that reads `NODE_AUTH_TOKEN`), install, Playwright's Chromium, the pinned Stele, `pnpm verify`, `tooling/release.ts`, then `pnpm -r publish --no-git-checks --tag <dist-tag>` with `NODE_AUTH_TOKEN` set to `GITHUB_TOKEN`. `permissions: contents: read, packages: write`. A concurrency group without cancellation keeps two tags from publishing at once. `pnpm -r publish` skips private packages and versions already in the registry, so a re-run after a partial failure publishes only what is missing. After publishing, `tooling/release.ts --check-private` reads each public package's visibility with `gh api /users/jensvansteen/packages/npm/<name>` (the unscoped name first, then the URL-encoded scoped name) and the workflow's token, and fails the release, naming each package, if any is not `private` or cannot be read (added at Jens's request after approval, under the scenario "Publish only to GitHub Packages with the workflow's token"; `packages: write` includes the read it needs). A package linked to this private repository through `repository` inherits its visibility, so the check guards against a package published unlinked.
6. **Consumer setup in the README.** A "Install" section with the two `.npmrc` lines, a classic personal access token with `read:packages` exported as `NODE_AUTH_TOKEN` locally, and in a consumer's CI `permissions: packages: read` with `NODE_AUTH_TOKEN: ${{ secrets.GITHUB_TOKEN }}` (the consumer repository must be granted read access to the packages). Each package README's install line uses the new name.
7. **Core's name follows the pin.** `parsePin` accepts `stele-spec` or `@jensvansteen/stele-spec` and keeps it in the pin. The installer checks `.stele/node_modules/<pin.package>/package.json`, and messages name `pin.package`. The four test helpers derive the fixture directory from `stele-artifact.json`'s `package`. Alternative: switch the pin now. Rejected: rc.15, the release the adapters are proven against, is published only as `stele-spec`; re-pinning is a separate change once core releases under the new name.
8. **Evidence of the workflow is a reading of it.** A real publish is the one thing this change must not do. A unit test reads `release.yml` and checks the trigger, the `main` guard, `pnpm verify` before publish, the permissions, the token, the registry, and that no other registry is named. The publish itself is proven the first time the maintainer tags.

## Risks / Trade-offs

- [The token cannot read a package's visibility, or the npm package's REST name differs] → the check fails the release rather than passing unchecked; the packages are already published by then, so the maintainer fixes visibility or the path and re-runs.
- [GitHub Packages with `GITHUB_TOKEN` can publish a new package only when it is linked to the repository] → `repository` names this repository; if the first publish is refused, the maintainer links the package once in its settings. Noted in the README's release section.
- [A consumer repository gets 403/404 with its own `GITHUB_TOKEN`] → the package's "Manage Actions access" must grant that repository read; documented next to the CI setup.
- [The pack test writes `dist/` into the working tree] → `dist/` is ignored by Git, and nothing else reads it during tests.
- [Earlier changes' plans still say `@stele/`] → stated in the proposal; they are historical plans, and archiving them later can update their wording deliberately.

## Migration Plan

1. Merge. Nothing is published.
2. To release: bump every public package to the same version, merge, and push `v<version>` on `main`.
3. Rollback: GitHub Packages allows deleting a private package version; a bad release is followed by a new version.

## Verification plan

Proposed, awaiting approval.

| Scenario | Level | Evidence ID | Placement | Rationale |
|---|---|---|---|---|
| Every public package is scoped and bound to GitHub Packages | unit | `scn.packagedistribution.3070067b8f45.unit` | `tooling/tests/distribution.test.ts` | Names, registry, repository, workspace dependencies, command names, and the absence of `@stele/` are facts of the manifests and tracked files, read in process. |
| A packed package is ready to install | integration | `scn.packagedistribution.5364d10b93e4.integration` | `tooling/tests/pack.test.ts` | The risk is in pnpm's rewriting of `workspace:*`, its `publishConfig` overrides, and the `prepack` build, which only a real `pnpm pack` shows; reading manifests cannot. |
| Choose the dist-tag from the version tag | unit | `scn.packagedistribution.701509148cfa.unit` | `tooling/tests/release.test.ts` | The choice is pure over the tag and temporary manifests. |
| Refuse a tag the packages do not carry | unit | `scn.packagedistribution.cd6637d813c1.unit` | `tooling/tests/release.test.ts` | The same pure check, with a malformed tag and mismatched temporary manifests. |
| Publish only to GitHub Packages with the workflow's token | unit | `scn.packagedistribution.ab98daa78f87.unit` | `tooling/tests/release-workflow.test.ts` | Publishing for real is excluded; reading the workflow is the lowest level that shows its trigger, guard, order, permissions, token, and registry. |
| The documented `.npmrc` resolves the scope to GitHub Packages | integration | `scn.packagedistribution.e238eca0ddd2.integration` | `tooling/tests/distribution.test.ts` | The risk is a snippet the package manager reads differently than intended; running `pnpm config get` against the README's snippet shows how it resolves. |
| Pin core's renamed package | unit | `scn.packagedistribution.898b44331206.unit` | `tooling/tests/pin.test.ts`, beside the existing pin tests | Pin parsing and the installed-version message are pure functions already tested there. |


## Release after the repository transfer

The repository moved to stele-build while the private packages stayed under @jensvansteen. The original workflow token received HTTP 403. The release now uses STELE_PACKAGES_TOKEN for publishing and checking visibility, with read-only repository permissions for checkout. A manual retry on main resolves an existing version tag to its commit, verifies ancestry, and checks out that commit before running the same release checks. This supersedes the original credential and retry details in decision 5.
