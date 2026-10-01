# stele-adapters

Stele's runner and UI/design-provider adapters, as separate packages of one pnpm workspace (jensvansteen/stele#60).

## Layout

| Path | Owns |
|---|---|
| `packages/adapter-kit/` | What every adapter shares; no tool-specific code |
| `packages/<adapter>/` | One adapter per package, with its own dependencies, bin, and tests |
| `tooling/` | The pinned-Stele installer |
| `stele-artifact.json` | The Stele release or commit whose contracts the adapters implement |
| `openspec/`, `stele.config.json` | Plans and self-verification |

## Boundaries

- **Contracts, not code, cross the boundary.** Never import or copy Stele core sources. The contracts and their fixtures come from the pinned artifact, installed into `.stele/` with `pnpm stele:install`.
- **Adapters report; Stele decides.** A runner hands Stele the report of what ran; a UI adapter writes inventories and results. Neither approves mappings, edits plans, records reviews, or decides verdicts.
- **Project-specific setup is configuration.** A stack's bootstrap, seeding, sign-in, or app IDs belong in the project's adapter configuration, never in a package.
- **Private-beta adapters** (such as a provider for a tool still in private beta) live in their own private repository with this layout and move here once the tool is public.
- Git commands in scripts and tests run without inherited `GIT_` variables (jensvansteen/stele#53).

## Working here

- Node 24 and pnpm. Packages are erasable TypeScript run directly by Node; `pnpm build` (and each package's `prepack`) emits `dist/` for publishing.
- Packages are private to GitHub Packages: every public package is `@jensvansteen/stele-<directory>` with `publishConfig.registry` `https://npm.pkg.github.com`, and command names stay unscoped (`stele-ui-paper`, `stele-runner-playwright`, …). Never publish to npmjs. Releases come only from a pushed `v<version>` tag on `main` (`.github/workflows/release.yml`), with every public package at that version; an agent never pushes a release tag.
- `pnpm verify` before review (the pre-push hook runs it): the pinned Stele, typecheck, tests, and `stele check --all`, as CI does. Conformance tests need the pinned Stele (`pnpm stele:install --checkout <stele checkout>`).
- `@jensvansteen/stele-ui-paper`'s live check against the real Paper Desktop runs only on demand, because Paper's weekly MCP quota is shared with the maintainer's own use of Paper. `pnpm verify`, the pre-push hook, and CI never reach Paper. To run it, use `gh workflow run paper-live.yml` on the Mac runner. Locally, export `STELE_UI_PAPER_LIVE_FILE` with the fixture file's ID, run `tooling/start-paper.sh`, then `pnpm --filter @jensvansteen/stele-ui-paper test:live`.
- Plan each change with OpenSpec under `openspec/changes/<change>` and check it with the pinned Stele (`pnpm stele verify --stage proposal --change <change>`, then `pnpm stele check --change <change>`). Plan approvals (`stele approve`) are the maintainer's; an agent never records one.
