## Context

`@stele/ui-figma` (openspec/changes/ui-figma) is the model: mappings name design nodes per member, discovery digests them, and capture renders a Storybook story or a running-app screen with Playwright and judges it with the kit's judgement. Its Figma side, a REST client and a `version-id` pin whose SHA-256 is the design digest, has no Paper counterpart.

What Paper offers, checked against Paper Desktop on 2026-09-30:

- Paper Desktop ships a stdio MCP relay, `/Applications/Paper.app/Contents/Resources/app.asar.unpacked/dist/cli-bin/darwin-arm64/paper mcp`, and also installs it as `~/.paper/bin/paper`. The server is `paper-desktop` 0.0.1 on protocol `2025-06-18`. The relay forwards to Desktop's local Streamable HTTP endpoint `http://127.0.0.1:29979/mcp`. It answers `initialize` and `tools/list` even while Desktop is closed. A call made while Desktop is closed answers "Paper Desktop isn't running. …". Per Paper's documentation, reads go to the file open in Desktop.
- There is no cloud or REST API, no file version, and no history.
- Every file-scoped tool answers two content items. The first is a text header `{"file":{"id","name"},"contentHash":{"tokens":"<fnv hex>"}}`, and the payload follows it. A failure answers `isError: true` with a text reason, such as "Cannot screenshot a page root node. Screenshot an artboard instead; …".
- `get_basic_info` answers `{fileName, pageName, pageId, url: "https://app.paper.design/file/<fileId>/<pageId>", rootNodeId: "root_node_<pageId>", nodeCount, artboardCount, artboards: […], pages: [{id, name, isActive}], fontFamilies, tokens: {items}}`.
- `get_node_info` takes `nodeIds` and answers with a `nodes` array of `{id, name, component, width, height, worldX, worldY, x, y, isVisible, isLocked, parentId, childIds, childCount, artboardId, textContent}`. Positions and sizes are `null` when layout decides them and the page is not measured.
- `get_jsx` answers the JSX as plain text, and `get_computed_styles` answers `{styles: {<nodeId>: {…css}}}`.
- The only file available locally was empty. A screenshot and the JSX of a real artboard are therefore still unobserved. Paper's tool description says a screenshot is "base64-encoded" and "automatically capped to fit API size limits".
- Paper's roadmap lists "MCP server" as done and names no remote MCP.

## Goals / Non-Goals

**Goals:** the adapter contract of `@stele/ui-figma` with Paper as the design source: component and screen mappings, a content digest in place of a version pin, capture with the same renderer and judgement, exit 3 for an unavailable Paper, the audit, and a live check on the maintainer's Mac.

**Non-Goals:**

- A remote Paper MCP transport. The seam exists, but no remote endpoint is implemented.
- Launching Paper Desktop from the adapter. Only `tooling/start-paper.sh`, used by the on-demand live check, starts it.
- Writing to a design, with any tool.
- Design tokens as members.
- Flows and recordings.
- Native app capture.
- Caching Paper answers. Without versions there is no key that stays true.

## Decisions

### 1. One endpoint interface, the stdio relay behind it

The MCP client talks to a Paper MCP endpoint through one small interface: `request(method, params)` and `close()`. `StdioRelayEndpoint` is the only implementation. It spawns `<relay> mcp` without a shell, speaks newline-delimited JSON-RPC 2.0, sends `initialize` (protocol `2025-06-18`, client `stele-ui-paper`) and `notifications/initialized`, and calls tools with `tools/call`. The relay path comes from `STELE_UI_PAPER_RELAY`, else `paper.relay` in `stele-ui-paper.json`, else the macOS app-bundle path, else `~/.paper/bin/paper`. Deadlines: 10 s for the handshake, 60 s per call.

The seam for a remote endpoint is a future `paper.url` in the configuration: a Streamable HTTP endpoint, with its token read from an environment variable and sent only as a header. Until it exists, the configuration refuses `url` with "only the local relay is supported". Discovery, capture, and the digest scheme depend only on the tool answers, so a remote endpoint changes none of them. The same seam would also serve Desktop's local HTTP endpoint.

*Alternatives:* Calling `http://127.0.0.1:29979/mcp` directly skips the relay but duplicates what Paper now treats as a legacy setup. It also fails less clearly while Desktop is closed. An MCP SDK dependency would bring a large tree for the four messages the adapter needs.

### 2. Read tools only, enforced in the client

The client has an allowlist and refuses any other tool name before sending it: `list_resources`, `get_basic_info`, `get_node_info`, `get_children`, `get_tree_summary`, `get_screenshot`, `get_jsx`, `get_computed_styles`, `get_tokens`, and `open_file`, and `list_files` for Paper versions before `list_resources` (change `paper-mcp-tools`). `open_file` is annotated read-only by Paper. It is called only when the listing shows the scope's file is not open, with the file ID alone, so it never switches the page a user is viewing. The client checks each answer's header against the requested file and refuses a mismatch.

### 3. The locator names a Paper file

A locator is `https://app.paper.design/file/<fileId>`, optionally with `/<pageId>`. Paper itself reports this URL form. Stele's provider allowlist accepts only http(s) prefixes, which rules out a `paper:` URI. Projects declare `"paper": {"allowedPrefixes": ["https://app.paper.design/file/<fileId>"]}`. Node IDs are unique within a file, so the page segment is informational and is not used to fetch. Mapping node IDs are Paper's own, such as `root_node_p-1-0` or an artboard ID, and match `^[A-Za-z0-9][A-Za-z0-9_:-]*$`.

### 4. A content digest in place of a version pin

Paper has no version to pin, so `sha256(locator)` would never change when the design does.

- **Node digest.** For each node the digest reads three answers:
  - the size from `get_node_info` (`width`, `height`);
  - the root's `get_computed_styles` without its placement properties (`position`, `left`, `top`, `right`, `bottom`, `inset`, `translate`, `transform` of the root only);
  - the `get_jsx` text requested with `styles: "inline"`, with line endings normalized and the same placement properties removed from the root element's `style`.

  These are serialized as canonical JSON with sorted keys and no whitespace, and hashed with SHA-256. Descendants keep their positions, because layout inside a design is content. Names, lock state, and world coordinates are left out.
- **Member source digest.** This is the SHA-256 of canonical JSON of `{variant: nodeDigest}`, with `*` as the key for a component.
- **Scope design digest.** This is the SHA-256 of canonical JSON `{"provider":"paper","file":<fileId>,"nodes":{<nodeId>: <nodeDigest>}}` over every node the mapping names. `stele-ui-paper digest <locator> <mapping>` prints it for the plan.
- **Discovery** never refuses a changed design. It is the refresh: it writes the inventory, sets `revision` to the current design digest, and logs the planned and current digests when they differ. Members whose content changed show as `changed` in Stele's delta, and the mapping approval goes stale.
- **Capture** computes the current design digest once per scope and request. When it differs from `scope.design.digest`, every capture of the scope is an `error`. The error reports the current digest as `designDigest`, which Stele reads as another design than planned (`UI_RESULT_DESIGN_MISMATCH`), and its reason names both digests and says to rediscover and record the new digest. Nothing is judged against an unapproved design. Recording the new digest is a deliberate plan change, as moving a Figma `version-id` is.

*Alternatives:*

- Hashing the whole file or page makes unrelated edits stale every scope.
- Paper's `contentHash.tokens` covers only the tokens.
- A screenshot hash depends on the renderer, not on the design.
- JSX alone may omit the root's resolved styles, so the digest also reads the computed styles, which cost one batched call.

### 5. Expected images from Paper's JPEG screenshot

The live check against Paper Desktop (fixture file `Stele-test`, artboard `1-0`, 318×338) showed that `get_screenshot` always answers `{type: "image", data, mimeType: "image/jpeg"}`. It takes `fileId`, `nodeId`, `scale`, and an optional `region`, so there is no way to ask for a PNG. The adapter therefore:

- asks for `get_screenshot(fileId, nodeId, scale: 2)`;
- decodes the JPEG with `jpeg-js` (0.4.4, pure JavaScript, pinned exactly);
- averages each 2×2 block into one pixel, a box filter with half-up rounding. This is deterministic on every machine, and it also smooths JPEG block noise;
- judges the result as a PNG at the node's size, the renderer's device scale factor of 1, and writes it as the expected image.

Any media type other than `image/jpeg` is an error naming it. A decoded size other than twice the node's `width`×`height` (±1 px) means Paper capped the image. That is an error naming both sizes, never a silent downscale.

*Rejected:*

- Paper's `export` tool can write PNGs, but it saves them into the user's `~/Downloads` under the node's name and answers only a file path. An adapter must not write into, or delete from, a user's Downloads, so the adapter never calls `export`, and it is not in the allowlist.
- Judging the JPEG at scale 1 keeps JPEG's block artefacts at full strength in the comparison. The judgement is `@stele/ui-figma`'s, and so are its defaults: white background and a size check for components, the dominant background and edge structure for screens.

### 6. Unavailable means exit 3

The adapter exits 3 and writes no result in these cases:

- spawning the relay fails (`ENOENT` or `EACCES`);
- the handshake misses its deadline or the relay exits;
- an answer's text says Paper Desktop is not running, or that the account's weekly MCP limit is reached ("Weekly MCP limit reached. It resets in 3 days. …", seen on Paper's free plan);
- Storybook or the app is unreachable for a capture that needs it.

Any other tool error is the capture's `error` or a failed discovery (exit 1). An example is a node that does not exist. `stele-ui-paper status` runs the handshake and lists Paper's files (`list_resources`, see change `paper-mcp-tools`), and exits 0 or 3. It never launches Desktop, because Paper's own relay instructions say agents must not.

### 7. Share the implementation side with ui-figma

The Playwright renderer is `render.ts`, which renders Storybook stories and running-app screens with sign-in, hidden overlays, and busy placeholders. It moves with the parsing of its configuration fields (`storybookUrl`, `appUrl`, `signIn`, `hide`, `busy`, `tolerances`, and the `STELE_UI_*_URL` overrides) into a new workspace package, `@stele/web-capture`, which has the optional `playwright` peer. `@stele/ui-figma` re-exports and uses it unchanged, and its tests stay as they are and must pass. The kit stays tool-free, as AGENTS.md requires. Copying render.ts would fork 300 lines that must evolve together. Depending on `@stele/ui-figma` would tie Paper projects to Figma code.

Mappings keep ui-figma's shape, with `paper` for `figma`:

- components use `{key, title, paper: {node}, story: {id, args}, code?, viewportWidth?, tolerance?}`;
- screens use `{key, title, route, routeFile?, user?, paper: {<variant>: nodeId}, ready?, click?, tolerance?}`.

`stele-ui-paper.json` holds the shared fields plus `paper.relay`. There is no `cache`.

### 8. A fake relay for evidence, the real Paper on demand

`tests/fake-paper-relay.ts` is an executable Node script with a shebang. It speaks the same line-delimited JSON-RPC and answers `tools/list` and the allowlisted tools from a design JSON named by `FAKE_PAPER_DESIGN`. It answers with the observed shapes above: a header item plus a payload, with screenshots as `{type: "image", data, mimeType}`. It appends every call to `FAKE_PAPER_LOG`, and it can play "Desktop isn't running" and the MCP limit. Screenshots are JPEGs at scale 2, as Paper answers them. `STELE_UI_PAPER_RELAY` points the adapter, and the pinned Stele in the conformance test, at it.

The fake relay and the pinned Stele are the evidence: the integration scenario runs Stele's own `stele ui discover` against the adapter command with the fake relay behind it. The real Paper Desktop is exercised by an **on-demand live check** that is not Stele evidence.

The reason is Paper's quota. The free plan allows a weekly number of MCP calls per account ("Weekly MCP limit reached. It resets in 3 days."), and that allowance is shared with the maintainer's own agent work in Paper. A live check that ran as required evidence on every CI run, or in `pnpm verify` and the pre-push hook, would spend that quota and fail whenever it ran out. An e2e entry that skips counts as a failed test in Stele, so the check cannot be optional evidence either.

The live check is `tests/live.ts`. Its name keeps it out of the package's `tests/*.test.ts`, so it never runs in `pnpm test`, `pnpm verify`, or the pre-push hook, and it has no `@verifies` anchor. It skips unless `STELE_UI_PAPER_LIVE_FILE` names the fixture file (an ID or a Paper file URL). It uses a scratch project:

- a screen mapping built from the file's first artboard (`get_basic_info`);
- a local HTTP server serving a page of that artboard's size and computed background;
- the real pinned Stele running `stele ui discover` twice and `stele ui capture --preview`.

It asserts that discovery is current and the digests are stable, and that the preview capture is `matched`. It calls only the adapter, whose client enforces decision 2.

It runs only when asked:

- **Locally:** export `STELE_UI_PAPER_LIVE_FILE`, run `tooling/start-paper.sh`, then `pnpm --filter @stele/ui-paper test:live`.
- **In CI:** `gh workflow run paper-live.yml`. The workflow is triggered by `workflow_dispatch` only, with no push, pull-request, or schedule trigger, and runs on `[self-hosted, stele-mac]`. It reads the fixture file from the repository variable and runs `tooling/start-paper.sh`, then runs `test:live` with `STELE_UI_PAPER_LIVE_REQUIRED=1`. When the script exits 3 it leaves a `::notice title=Paper not available::` instead of running the check.

`tooling/start-paper.sh` starts Paper with `open -g -a Paper` when Paper does not answer, and polls `stele-ui-paper status` for up to 90 s. It exits 3 at once when the variable is unset or Paper answers with the MCP limit, since waiting cannot help. It also exits 3 when Paper still does not answer after the wait.

The runner is the maintainer's signed-in macOS user. The workflow never signs in, downloads Paper, or handles credentials.

This supersedes two earlier plans. The first was a `Paper live` job on every CI run. The second made the check required e2e evidence inside `self-verify`, with a scenario "Discover and capture a live Paper design". That scenario and its evidence entry are removed.

## Risks / Trade-offs

- [JPEG compression and a 2× box filter make the expected image differ slightly from Paper's canvas] → The kit's per-pixel threshold and tolerances absorb flat-colour noise. The live check judges a real JPEG against a rendered page.
- [Paper limits MCP use per account and week; the free plan ran out during development] → A limit answer is exit 3, not an error. The adapter lists Paper's files once per run, and each discovery or capture reads each mapped node once. The live check runs once per CI run.
- [`get_jsx` might carry an artboard's canvas position, signed asset URLs, or generated IDs that vary between calls] → The on-demand live check asserts that two discoveries give equal digests. Normalization is kept small and extended only for what it shows.
- [Reads go to the file open in Desktop; a closed file or an inactive page may answer `null` sizes] → The adapter opens the file with `open_file` (decision 2). A `null` size is an error naming the node and asking to open its page.
- [The design can change between the digest and the screenshot] → The window is seconds long. The next discovery shows the change.
- [The design digest depends on the mapping, so adding a member changes it] → That is intended: the digest covers the design as mapped. A mapping change already makes the approval stale.
- [Moving render.ts touches ui-figma's code] → ui-figma's unchanged tests are the regression net. The move adds no behavior and no anchors.
- [The live check is not evidence, so a Paper change in answer shapes shows up only when someone runs it] → Run `gh workflow run paper-live.yml` after a Paper Desktop update, or before a release. The fake relay encodes the shapes the live check observed: the file header, and a JPEG at scale 2.

## Verification plan

Approved by jensvansteen on 2026-09-30, confirmed in chat.

| Scenario | Level | Evidence ID | Placement | Rationale |
|---|---|---|---|---|
| Refuse a scope that is not a Paper file | unit | `scn.uipaper.0257bba2d31f.unit` | `packages/ui-paper/tests/adapter.test.ts` | Pure over the request; the design source is a fake. |
| Report a design changed since its plan | unit | `scn.uipaper.56f2e8e48746.unit` | `packages/ui-paper/tests/adapter.test.ts` | The fake design source changes one node between plan and capture; the risk is the digest comparison and what the entry reports. |
| Write one member per mapping entry | unit | `scn.uipaper.fb6cc6a13893.unit` | `packages/ui-paper/tests/adapter.test.ts` | A fake design source; the inventory is file output. |
| Digest a member position-independently | unit | `scn.uipaper.b0a5f85f95cf.unit` | `packages/ui-paper/tests/digest.test.ts` | Pure over node answers: move, text change, resize. |
| Discover through Stele | integration | `scn.uipaper.1b370c81baa6.integration` | `packages/ui-paper/tests/conformance.test.ts` | The risk is the contract with the real pinned Stele: its request, provider allowlist, and inventory validation; the fake relay serves the design. |
| Judge stories and screens | unit | `scn.uipaper.5f43791146ad.unit` | `packages/ui-paper/tests/adapter.test.ts` | Fakes return fixed PNGs; the judgement is the kit's. |
| Report a render it cannot judge | unit | `scn.uipaper.7f79a718537b.unit` | `packages/ui-paper/tests/adapter.test.ts` | The fake design source answers a PNG and a JPEG at scale 1, which is capped below twice the node. |
| Write results that match Stele's schemas | unit | `scn.uipaper.818c10df2d83.unit` | `packages/ui-paper/tests/conformance.test.ts` | Schema validation in process against the pinned Stele's schemas. |
| Speak MCP through the configured relay | unit | `scn.uipaper.065c5b0bdb25.unit` | `packages/ui-paper/tests/paper.test.ts` | A fake relay executable over real stdio; the risk is the framing and handshake, which a fake shows without Paper. |
| Call only Paper's read tools | unit | `scn.uipaper.f0295eaa623b.unit` | `packages/ui-paper/tests/paper.test.ts` | The fake relay logs every call; the client's refusal is in process. |
| Exit 3 without Paper Desktop or a service | unit | `scn.uipaper.b29fe12cfdf9.unit` | `packages/ui-paper/tests/adapter.test.ts` | A missing path, a fake relay answering "isn't running", and an unreachable local port stand for each unavailable dependency. |
