## Why

Paper changed its MCP server, and `@jensvansteen/stele-ui-paper` still calls the old surface. Checked against Paper Desktop 0.5.15 on 2026-10-05, the relay's tool list has no `list_files`: Paper renamed it `list_resources`, and the answer lists files and folders under `resources` instead of files under `files`. Every discovery, capture, and `stele-ui-paper status` starts by listing files, so each now fails with "Unknown tool: list_files". Paper's own documentation also calls the local Streamable HTTP endpoint legacy and the stdio relay (`paper mcp`) current, which the adapter already speaks.

Nothing else the adapter calls changed: the file-scoped read tools keep their arguments, header, and payload shapes, and `get_screenshot` still answers only JPEG.

## What Changes

- List files with `list_resources`. Read its `resources` entries, treat only entries of type `file` as files, and use their `open` flag as before.
- Keep working against the Paper versions that still have `list_files`: when the relay does not know `list_resources`, ask `list_files`. Any other failure of `list_resources` is not retried.
- Name both tools when Paper knows neither, as a failed run (exit 1), not as an unavailable Paper.
- Check the read-tool allowlist against a recorded copy of Paper's tool list, so that a rename or a new write tool is found by a test instead of by a failing run. The allowlist stays closed: new Paper tools, including the read-annotated `export`, `export_combined_pdf`, `find_nodes`, and `finish_working_on_nodes`, are not called.
- Record Paper's current answer shapes as fixtures with invented content, serve them from the fake relay in the current and the older mode, and run the conformance check against both.
- Update the README and the `ui-paper` design notes that name `list_files`.

Not changed: the stdio relay and its resolution order, the read-only rule, the digests, screenshots, mappings, and exit codes. Paper's new layer-order, reparent, image-generation, token-writing, and WebMCP features are write or browser features that the read-only adapter does not use. Paper's `get_tokens` and `find_nodes` have no use in the adapter's scope today.

## Capabilities

### New Capabilities

- `paper-mcp-tools`: How the Paper adapter follows Paper's MCP tool surface: listing files, older Paper versions, and the read-only allowlist.

### Modified Capabilities

None. `ui-paper` is still an unarchived change, and this change adds behavior beside it in a new capability, as `design-flows` did, so no delta conflicts with it.

## Impact

- `packages/ui-paper`: `src/paper.ts` (the allowlist and `PaperClient.files`), `tests/fake-paper-relay.ts`, new fixtures under `tests/fixtures/`, `tests/paper.test.ts`, `tests/conformance.test.ts`, `README.md`.
- `openspec/changes/ui-paper/design.md`: two sentences that name `list_files`.
- No change to the published command, configuration, or relay requirements. Releases still come from a version tag, which this change does not push.
