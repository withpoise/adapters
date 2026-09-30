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

- Node 24 and pnpm. Packages are erasable TypeScript run directly by Node; `pnpm build` emits `dist/` for publishing.
- `pnpm verify` before review (the pre-push hook runs it): the pinned Stele, typecheck, tests, and `stele check --all`, as CI does. Conformance tests need the pinned Stele (`pnpm stele:install --checkout <stele checkout>`).
- `@stele/ui-paper`'s live check is approved e2e evidence, so `pnpm verify` and the pre-push hook also need Paper Desktop installed, signed in, and running. They also need `STELE_UI_PAPER_LIVE_FILE` exported with the ID of the read-only Paper fixture file. `tooling/start-paper.sh` starts Paper and waits until it answers. Without either, `stele check --all` fails on the skipped live test. CI's `self-verify` job, on the Mac, does the same.
- Plan each change with OpenSpec under `openspec/changes/<change>` and check it with the pinned Stele (`pnpm stele verify --stage proposal --change <change>`, then `pnpm stele check --change <change>`). Plan approvals (`stele approve`) are the maintainer's; an agent never records one.
