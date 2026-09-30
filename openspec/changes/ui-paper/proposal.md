## Why

Projects that design in Paper (paper.design) rather than Figma have no Stele UI adapter (jensvansteen/stele-adapters#12). Paper differs from Figma where `@stele/ui-figma` relies on Figma: it has no REST API and no file versions, and its designs are read through Paper Desktop's local MCP relay, so the Figma adapter's version pin and REST client cannot be reused. The implementation side, Storybook stories and screens of the running app judged with the kit's judgement, is the same.

## What Changes

- Add `@stele/ui-paper` with the command `stele-ui-paper --request <path>`, reading designs through Paper Desktop's MCP relay (`paper mcp` over stdio) with Paper's read tools only, behind an endpoint seam that a remote Paper MCP can later fill.
- A scope's design is a Paper file URL. Because Paper keeps no versions, the design digest is a content digest of the nodes the scope's mapping names. `stele-ui-paper digest` prints it for the plan. Discovery digests each member from its nodes' content, ignoring where they sit on the canvas. A capture of a design that has changed since the plan recorded its digest reports the current digest, so Stele fails it as a design mismatch.
- Capture renders the story or screen as `@stele/ui-figma` does. It judges the render against Paper's screenshot of the node, which Paper answers as a JPEG at scale 2 and the adapter reduces to the node's size, with the kit's judgement. The adapter writes the expected, actual, and diff images as PNGs.
- Exit 3 when the relay is missing, Paper Desktop is not running, the account's Paper MCP limit is reached, or Storybook or the app is unreachable; `stele-ui-paper status` reports whether Paper answers.
- `stele-ui-paper audit` runs the captures of a whole mapping outside Stele.
- Move the Storybook and running-app renderer and its configuration out of `@stele/ui-figma` into a shared `@stele/web-capture` package, with no change to `@stele/ui-figma`'s behavior.
- Prove the adapter with a fake MCP relay against Stele's schemas and through the pinned Stele's `stele ui discover`. A live check against the real Paper Desktop runs on demand only, locally or through a `workflow_dispatch` workflow on the self-hosted Mac. It reads a read-only fixture file the maintainer owns, and it is not Stele evidence, because Paper's weekly MCP quota is shared with the maintainer's own use of Paper.

## Capabilities

### New Capabilities

- `ui-paper`: Verifying UI against Paper designs for Stele.

### Modified Capabilities

None.

## Impact

- New packages `@stele/ui-paper` and `@stele/web-capture`, which has an optional peer dependency on `playwright`. `@stele/ui-figma` imports its renderer and service configuration from `@stele/web-capture`.
- Runtime: Paper Desktop with its bundled `paper` CLI on the machine that discovers or captures; no Paper credentials pass through the adapter.
- CI: a `Paper live` workflow (`.github/workflows/paper-live.yml`), triggered only by hand, on the `stele-mac` runner. It is configured by the repository variable `STELE_UI_PAPER_LIVE_FILE`. `pnpm verify` and every other CI job never reach Paper.
