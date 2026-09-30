# stele-adapters

Runner and UI/design-provider adapters for [Stele](https://github.com/jensvansteen/stele), built on the contracts Stele publishes. Each is a separate package; a project installs the ones it needs next to Stele and names them in `stele.config.json`. Stele core never embeds them.

| Package | What it does | Status |
|---|---|---|
| [`@stele/adapter-kit`](packages/adapter-kit) | Shared pieces: Stele's runner arguments, Playwright-shaped reports, the UI adapter contract and media, image comparison, processes, locks | ready |
| [`@stele/runner-playwright`](packages/runner-playwright) | Playwright journeys in a disposable environment | ready |
| `@stele/runner-maestro` | React Native journeys on the iOS simulator | #3 |
| [`@stele/web-capture`](packages/web-capture) | The implementation side of the web UI adapters: Storybook and running-app capture with Playwright, and the judgement | ready |
| [`@stele/ui-figma`](packages/ui-figma) | Figma design provider with Storybook and running-app capture | ready |
| [`@stele/ui-paper`](packages/ui-paper) | Paper design provider through Paper Desktop's MCP relay, with Storybook and running-app capture | ready |

## Contracts

`stele-artifact.json` pins the Stele whose contracts the adapters implement: `fixtures/test-runner/v1` (what Stele passes a Playwright-shaped runner and what it reads back) and `fixtures/ui-adapter/v1` (UI adapter requests, inventories, results, and their JSON Schemas). Every package tests itself against them.

```bash
pnpm install
pnpm stele:install --checkout ../stele   # a Stele checkout at the pinned commit
pnpm test
```

`pnpm verify`, which the pre-push hook runs, also runs `@stele/ui-paper`'s live check against Paper Desktop. Paper must be running and signed in, and `STELE_UI_PAPER_LIVE_FILE` must name the Paper fixture file:

```bash
export STELE_UI_PAPER_LIVE_FILE=<fixture file ID>
tooling/start-paper.sh   # starts Paper if needed and waits until it answers
pnpm verify
```

In CI the pinned commit is built from source (`--source`) until a private release carries the contracts; then `--release`.

## License

MIT
