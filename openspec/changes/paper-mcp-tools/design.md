## Context

Checked against Paper Desktop 0.5.15 on 2026-10-05, through its bundled relay (`paper mcp`, server `paper-desktop` 0.0.1, protocol `2025-06-18`), with read-only calls only: `tools/list`, `list_resources`, `get_basic_info`, `get_node_info`, `get_children`, `get_computed_styles`, `get_jsx`, `get_screenshot`, and `get_tokens`.

- **Transport.** Paper's MCP documentation (https://paper.design/docs/mcp) says that "the Connect your agent dialog now installs stdio via the Paper CLI", with `"command": "/path/to/paper", "args": ["mcp"]`, and that the older Streamable HTTP endpoint `http://127.0.0.1:29979/mcp` is legacy, kept for backward compatibility while Desktop is open. The adapter already speaks the stdio relay, so its transport and relay resolution do not change. The documentation lists no authentication beyond the agent's own permission prompt. A remote MCP is "coming soon" in the build log (https://paper.design/build-log, September 2026), and the adapter's `paper.url` stays refused until one exists.
- **Tool list.** The relay lists 36 tools. Compared with the adapter's allowlist, `list_files` is gone. `list_resources` replaces it: "Lists files and folders. Each item has type "file" or "folder" and parentId … Open files are listed first. `open` means the file is a desktop tab." It takes only `limit` (1 to 200, default 50) and answers `{teamId, teamName, resources: [{id, name, type, parentId?, updatedAt, createdAt, open?, active?, draft?}], count}`, and a `truncated` marker when the limit cut the list. The old tool answered `{teamId, teamName, files, count}`. Asked for `list_files`, the relay answers `isError: true` with the text "Unknown tool: list_files".
- **Unchanged tools.** `open_file`, `get_basic_info`, `get_node_info`, `get_children`, `get_tree_summary`, `get_screenshot`, `get_jsx`, `get_computed_styles`, and `get_tokens` keep the arguments the adapter sends. The file-scoped answers keep their header, `{"file": {"id", "name"}, "contentHash": {"tokens": …}}`, and their payload shapes. `get_screenshot` still answers one `image/jpeg` item and takes only `nodeId`, `scale`, and `fileId`. `get_basic_info` now also lists `rootNodeId` (still `root_node_<pageId>`), and `open_file` "returns a get_basic_info response".
- **New tools.** `find_nodes`, `get_fill_image`, `get_font_family_info`, `get_guide`, `get_selection`, comment tools, `create_file`, `create_page`, `rename_pages`, `rename_resource`, `rename_nodes`, `move_nodes` (reorder and reparent, as the April build log announces), `duplicate_nodes`, `create_tokens`, `set_tokens`, and `finish_working_on_nodes`. Paper's instructions say an agent must call `get_guide` before other tools; the server does not enforce it, and the adapter, which writes nothing, does not call it. `export` and `export_combined_pdf` carry the read-only annotation although `export` writes files to the user's Downloads folder (ui-paper, decision 5), so the allowlist keeps them out and a test says so.
- **What the build log does not change for the adapter.** In-app agent setup, WebMCP in the browser app, image generation, and token creation are write or browser features. `get_node_info` reports `imageGeneration` status for generated image layers, which the digest ignores.

## Goals / Non-Goals

**Goals:** keep discovery, capture, and `status` working on the current Paper, keep working on a Paper that still has `list_files`, and make the next tool rename a test failure.

**Non-Goals:**

- Using `list_resources` folders or teams, `find_nodes`, `get_tokens` as members, or `get_basic_info`'s `rootNodeId` (`root_node_<pageId>` still holds).
- Calling `get_guide`, or any tool that writes.
- A remote or WebMCP endpoint.
- Probing `tools/list` at run time. Calling `list_resources` and falling back costs one failed call only on an old Paper, and `tools/list` would cost one call on every run.

## Decisions

### 1. `list_resources` first, `list_files` when it is unknown

`PaperClient.files()` calls `list_resources` with `limit: 200`, the largest Paper allows, and keeps the entries whose `type` is `file` as `{id, open}`. An entry without a `type` is read as a file, so a Paper that answers files in `resources` without it still works. When the call fails with an unknown-tool answer ("Unknown tool: list_resources", as an `isError` answer or a JSON-RPC error), it calls `list_files` with `limit: 200` and reads `files`. Any other failure, including Desktop not running and the MCP limit, is raised as before, so exit codes are unchanged. When both tools are unknown, the error names both. `list_files` stays in the allowlist as the one retired entry, only for older Paper versions.

The fallback is cheap, which is why it stays: the docs show Paper shipping the stdio setup and the HTTP endpoint side by side for backward compatibility, and Paper Desktop updates are the user's to apply. It is dropped when Paper's own documentation stops supporting a version without `list_resources`.

Open files are listed first, so a limit of 200 cannot hide an open file unless more than 200 are open. A closed file that falls beyond the limit is opened with `open_file`, as when it is closed. `open_file` on an open file is harmless but changes nothing, and the answer is read as a basic info, which the adapter ignores.

*Alternatives:* checking `tools/list` first costs a call on every run. Dropping `list_files` support breaks every project whose Paper has not updated, for the price of one fallback branch.

### 2. The allowlist is checked against Paper's recorded tool list

`tests/fixtures/paper-0.5.15-tools.json` is the relay's `tools/list` answer, recorded 2026-10-05 and kept to names, annotations, and input schemas (Paper's own text, no user content). A test asserts that every allowlisted tool except `list_files` appears in it with `readOnlyHint: true`, that every tool annotated `destructiveHint` is absent from the allowlist, and that `export` and `export_combined_pdf` are absent. To follow a later Paper, record the new list over the file and let the test show what moved.

### 3. Fixtures with invented content, served by the fake relay

`tests/fixtures/` also holds the current shapes Paper answered, with invented names and IDs: `list-resources.json` (a file, a folder, and a draft) and `list-files-legacy.json`. The fake relay answers `list_resources` from the design's `resources` by default and plays an older Paper with `legacy: true` (`list_resources` and `list_files` swapped), or a Paper without either with `noListing: true`. It serves `tools/list` from the recorded tool list, so the unknown-tool answer is the real text.

## Verification plan

Proposed, awaiting approval.

| Scenario | Level | Evidence ID | Placement (advisory) | Rationale |
|---|---|---|---|---|
| Open a file only when the listing shows it closed | unit | `scn.papermcptools.58711e2681ca.unit` | `packages/ui-paper/tests/paper.test.ts`, beside the read-tool test | The risk is reading `resources` wrongly, such as taking a folder for a file or opening an open file; a fake relay over real stdio, as in ui-paper's relay tests, logs each call without Paper. |
| Serve a Paper that only has list_files | unit | `scn.papermcptools.d7d223b26f30.unit` | `packages/ui-paper/tests/paper.test.ts` | The risk is the fallback trigger and its call count; the fake relay answers the real unknown-tool text, so no real Paper is needed. |
| Name both listing tools when Paper knows neither | unit | `scn.papermcptools.78770257007a.unit` | `packages/ui-paper/tests/paper.test.ts` | The risk is a misleading exit code or message; it is pure over a fake relay answer. |
| Check the allowlist against Paper's recorded tool list | unit | `scn.papermcptools.724394651b6a.unit` | `packages/ui-paper/tests/paper.test.ts`, reading `tests/fixtures/paper-0.5.15-tools.json` | The risk is a rename or a new write tool going unseen; the recorded real answer is the evidence and needs no live Paper. |
| Discover through Stele on the current and the older Paper | integration | `scn.papermcptools.d455ea4c26d9.integration` | `packages/ui-paper/tests/conformance.test.ts`, beside the existing discovery scenario | Only the real pinned Stele shows that it accepts the inventory in both modes; a unit test cannot, and the live Paper stays out of evidence because of its weekly MCP quota (ui-paper, decision 8). |

## Risks / Trade-offs

- The fake relay can drift from Paper again. The recorded tool list and the shape fixtures bound that drift, and the on-demand live check (`paper-live.yml`) catches it when run. It was not run for this change; it is the maintainer's to run, because it spends the shared MCP quota.
- A Paper that renames `list_resources` too fails with a message naming both tools until the allowlist and fallback are updated.
