## 1. Rename

- [x] 1.1 Rename every public package to `@jensvansteen/stele-<directory>` and the tooling package to `@jensvansteen/stele-adapters-tooling`; update workspace dependencies, imports in sources and tests, fixtures, READMEs, AGENTS.md, `tooling/start-paper.sh`, and the `--filter` names in `ci.yml` and `paper-live.yml`; run `pnpm install` to refresh the lockfile. Verify: `pnpm typecheck` and `pnpm test` pass, and `git grep '@stele/' -- ':!openspec/changes/' ` finds nothing.
- [x] 1.2 Add `publishConfig.registry`, `repository` with `directory`, and `prepack` to each public package. Verify with `tooling/tests/distribution.test.ts` (`scn.packagedistribution.3070067b8f45.unit`).
- [x] 1.3 Add `tooling/tests/pack.test.ts`, packing every public package with real pnpm. Verify `scn.packagedistribution.5364d10b93e4.integration` passes, and `pnpm pack` each package by hand and list the tarballs' contents.

## 2. Release

- [x] 2.1 Add `tooling/release.ts --tag <tag>`: check the tag and every public package's version, print the dist-tag. Verify with `tooling/tests/release.test.ts` (`scn.packagedistribution.701509148cfa.unit`, `scn.packagedistribution.cd6637d813c1.unit`).
- [x] 2.2 Add `.github/workflows/release.yml` on `stele-mac` as design decision 5 describes, and list `stele-mac` usage in its header comment. Verify with `tooling/tests/release-workflow.test.ts` (`scn.packagedistribution.ab98daa78f87.unit`) and, if available, `actionlint`.
- [x] 2.3 After publishing, fail the release unless every public package is private (`tooling/release.ts --check-private`, `gh api` with the workflow's token), naming each package that is not. Verify with a fake `gh` in `tooling/tests/release-workflow.test.ts` (`scn.packagedistribution.ab98daa78f87.unit`).

## 3. Consumers

- [x] 3.1 Add the README's install and release sections and each package README's install line. Verify with `scn.packagedistribution.e238eca0ddd2.integration` in `tooling/tests/distribution.test.ts`.

## 4. Core's new name

- [x] 4.1 Let `parsePin` accept `@jensvansteen/stele-spec`, make the installer and its messages use `pin.package`, and derive the four conformance helpers' fixture directory from the pin. Verify with `tooling/tests/pin.test.ts` (`scn.packagedistribution.898b44331206.unit`) and the unchanged conformance tests with the rc.15 pin.

## 5. Gate

- [x] 5.1 Run `pnpm stele validate --change private-distribution`, then `pnpm verify`, and fix what they report.
