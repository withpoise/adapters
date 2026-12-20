# stele-adapters

Runner and UI/design-provider adapters for [Stele](https://github.com/withpoise/stele), built on the contracts Stele publishes. Each is a separate package; a project installs the ones it needs next to Stele and names them in `stele.config.json`. Stele core never embeds them.

| Package | What it does | Status |
|---|---|---|
| [`@jensvansteen/stele-adapter-kit`](packages/adapter-kit) | Shared pieces: Stele's runner arguments, Playwright-shaped reports, the UI adapter contract and media, image comparison, processes, locks | ready |
| [`@jensvansteen/stele-runner-playwright`](packages/runner-playwright) | Playwright journeys in a disposable environment | ready |
| `@jensvansteen/stele-runner-maestro` | React Native journeys on the iOS simulator | #3 |
| [`@jensvansteen/stele-web-capture`](packages/web-capture) | The implementation side of the web UI adapters: Storybook and running-app capture with Playwright, and the judgement | ready |
| [`@jensvansteen/stele-ui-figma`](packages/ui-figma) | Figma design provider with Storybook and running-app capture | ready |
| [`@jensvansteen/stele-ui-paper`](packages/ui-paper) | Paper design provider through Paper Desktop's MCP relay, with Storybook and running-app capture | ready |

## Install

The packages are private and published only to GitHub Packages, under the `@jensvansteen` scope; nothing is on npmjs. Your account (or, in CI, your repository) needs read access to them. Add the following to your user-level `~/.npmrc`. [pnpm restricts variable expansion in project credentials](https://pnpm.io/npmrc).

```ini
@jensvansteen:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Keep the placeholder as written. In CI, use a temporary user config selected by `NPM_CONFIG_USERCONFIG`. Then install what the project uses, such as `pnpm add -D @jensvansteen/stele-ui-paper`. The command names (`stele-ui-figma`, `stele-ui-paper`, `stele-runner-playwright`, `stele-runner-maestro`) are the same as before the packages moved to the scope.

- **On your machine:** create a classic personal access token with the `read:packages` scope (GitHub Packages' npm registry does not accept fine-grained tokens), and export it as `NODE_AUTH_TOKEN`.
- **In CI:** give the job `permissions: packages: read` and set `NODE_AUTH_TOKEN: ${{ secrets.GITHUB_TOKEN }}` on the install step. In each package's settings on GitHub, under "Manage Actions access", grant the consuming repository read access; without it the install fails with 403 or 404.

## Release

Every public package moves in lockstep. To release, set every package under `packages/` to the same version, merge to `main`, and push the tag:

```bash
git tag v0.2.0-rc.1 && git push origin v0.2.0-rc.1
```

The release workflow verifies that the tagged commit is on `main`, runs `pnpm verify`, and checks every public package version against the tag. It publishes to GitHub Packages under `next` for prereleases and `latest` for stable versions. It then verifies that every package is private.

Set the Actions secret `STELE_PACKAGES_TOKEN` to a classic token with package read and write access for the `@jensvansteen` packages. Only the publish and privacy steps use it. The separate `STELE_RELEASE_TOKEN` downloads the pinned core release.

To retry an existing tag with the current workflow, run `gh workflow run release.yml --repo withpoise/stele-adapters --ref main -f tag=v0.1.3` with the intended tag. This checks out the tagged commit and skips versions already published. Use the current release tag to avoid moving a dist-tag back to an older version.

## Contracts

`stele-artifact.json` pins the Stele whose contracts the adapters implement: `fixtures/test-runner/v1` (what Stele passes a Playwright-shaped runner and what it reads back) and `fixtures/ui-adapter/v1` (UI adapter requests, inventories, results, and their JSON Schemas). Every package tests itself against them.

```bash
pnpm install
pnpm stele:install --checkout ../stele   # a Stele checkout at the pinned commit
pnpm test
```

`@jensvansteen/stele-ui-paper`'s live check against the real Paper Desktop is not part of `pnpm verify` or CI, because Paper's weekly MCP quota is shared with the maintainer's own use of Paper. Run it locally on demand with Paper running and signed in:

```bash
export STELE_UI_PAPER_LIVE_FILE=<fixture file ID>
tooling/start-paper.sh   # starts Paper if needed and waits until it answers
pnpm --filter @jensvansteen/stele-ui-paper test:live
```

In CI the pinned commit is built from source (`--source`) until a private release carries the contracts; then `--release`.

## License

MIT
