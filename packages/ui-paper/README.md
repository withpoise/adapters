# @jensvansteen/stele-ui-paper

A [Stele](https://github.com/jensvansteen/stele) UI adapter with [Paper](https://paper.design) as the design provider. It discovers a scope's members from a project-owned mapping of Paper nodes. It reads their content through Paper Desktop's MCP relay, calling Paper's read tools only. It renders the implementation side, a Storybook story for a component or a screen of the running app at the variant's viewport, with [`@jensvansteen/stele-web-capture`](../web-capture), and judges each capture against Paper's screenshot of the node. Stele never compares pixels; this adapter decides `matched` or `mismatched`.

Install it from GitHub Packages with the `.npmrc` that the [repository README](../../README.md#install) describes: `pnpm add -D @jensvansteen/stele-ui-paper`. Its command keeps the name `stele-ui-paper`.

```json
// stele.config.json
{ "ui": {
    "providers": { "paper": { "allowedPrefixes": ["https://app.paper.design/file/01EXAMPLEPAPERFILE00000000"] } },
    "adapter": { "command": ["npx", "stele-ui-paper"] } } }
```

## Scopes

- **Design**: `design.locator` is the Paper file URL, `https://app.paper.design/file/<file id>`, optionally with `/<page id>` as Paper shows it. `design.digest` is the design's content digest, described below; print it with `npx stele-ui-paper digest <locator> <mapping.json>` (add the scope's variants, `light,dark`, for a storybook mapping whose links name variants).
- **Entrypoint**: `kind` is `storybook` for a component set, `web-app` for a surface set, and `web-flow` for a flow; `ref` names the mapping file. A mapping of the wrong kind for its scope fails discovery.
- **Variants**: a component set usually has one variant. A screen set or a flow plans viewports, such as `desktop` 1440×1000 and `mobile` 375×812.

## The digest

Paper keeps no file versions, so a scope cannot pin one. Instead, digests are taken over the design's content:

- **A node's digest** covers its size from `get_node_info`, its computed styles from `get_computed_styles`, and its JSX with inline styles from `get_jsx`. Line endings are normalized. The node's own placement (`position`, `left`, `top`, `right`, `bottom`, `inset`, `translate`, and `transform`) is removed from the styles and from the JSX root's style. Moving an artboard on the canvas therefore changes nothing, while editing or resizing it changes the digest.
- **A member's source digest** covers its node per variant.
- **The design digest** covers every node the mapping names, in the Paper file, and for a flow each variant's artboards in order: reordering, adding, removing, or editing an artboard changes it, while moving one within its place in the order does not.

Discovery always writes the inventory, with the current design digest as its `revision`. When that digest is not the one the plan records, discovery logs both. Changed members appear as `changed` in Stele's delta, and the mapping approval goes stale.

A capture of a scope whose design changed since the plan does not judge anything. It is an `error` that reports the current digest, which Stele fails as another design than planned. To accept the change, record the new digest in the plan; this is a deliberate plan change.

## Mappings

The shape is `@jensvansteen/stele-ui-figma`'s, with `paper` naming Paper node IDs:

```json
{ "kind": "components", "members": [
  { "key": "button-primary", "title": "Button — primary", "paper": { "node": "1-0" },
    "code": { "component": "Button", "file": "packages/ui/src/button.tsx" },
    "story": { "id": "atoms-button--playground", "args": { "variant": "primary" } } } ] }
```

```json
{ "kind": "screens", "members": [
  { "key": "orders", "title": "Orders", "route": "/orders", "user": "shopper@example.com",
    "paper": { "desktop": "2-0", "mobile": "3-0" }, "ready": "main" } ] }
```

A member's `tolerance` overrides the default for it, and a component's `paper.variants` names another node for a planned variant.

Flows, storybook mappings, per-variant designs, and thumbnails work as in [`@jensvansteen/stele-ui-figma`](../ui-figma#flows), with these Paper specifics:

- **Designs per variant**: every member lists every planned variant with a `render`. A variant with a node declares the scope's Paper file URL as its locator, the node ID as selector, and the node's content digest. A `notApplicable` reason is judged against the member's first design; a variant with neither is a missing design whose capture is `unavailable` ("no paper design for variant tablet").
- **Flows**: a source is a page, `{ "page": "<page id>" }`. Its checkpoints are the page's visible artboards (the children of `root_node_<page id>`, read with `get_node_info`) in reading order. Paper has no prototype links, so a `prototype` source is refused.

  ```json
  { "kind": "flow", "user": "shopper@example.com",
    "sources": { "desktop": { "page": "p-1-0" }, "mobile": { "page": "p-2-0" } }, "record": ["desktop"],
    "checkpoints": [ { "key": "cart", "frame": "Cart", "route": "/cart" } ] }
  ```

- **Storybook links**: a story's design entry counts when its `url` is the scope's Paper file URL and its `node` names the node, such as `{ "type": "link", "url": "https://app.paper.design/file/<file id>", "node": "1-0" }`. Overrides use `paper: { "node": … }`.
- **Thumbnails**: `"thumbnails": { "width": 320 }` takes one extra `get_screenshot` at scale 1 per declared design, reduced with the box filter. Each call counts against Paper's weekly MCP allowance, so they are off by default.

## Paper Desktop and the relay

The adapter starts Paper's CLI as `<relay> mcp` and speaks MCP over stdio. It uses the first relay it finds:

1. `STELE_UI_PAPER_RELAY`;
2. `paper.relay` in the configuration;
3. the app bundle's `/Applications/Paper.app/Contents/Resources/app.asar.unpacked/dist/cli-bin/darwin-arm64/paper` on macOS;
4. the `~/.paper/bin/paper` that Paper Desktop installs.

The relay needs Paper Desktop running and signed in, with edit access to every file a mapping names: Paper refuses MCP for a file its user can only view ("Edit access is required to use MCP for this file"), even for the read tools the adapter uses. The adapter never starts Desktop and never handles Paper credentials. It calls only `list_resources`, `open_file`, `get_basic_info`, `get_node_info`, `get_children`, `get_tree_summary`, `get_screenshot`, `get_jsx`, `get_computed_styles`, and `get_tokens`, and refuses any other tool before sending it, `export` included, which Paper marks read-only although it saves files into the Downloads folder. `list_resources` lists Paper's files and folders, and only its `file` entries count. A Paper that predates it (Paper replaced `list_files` with it) is asked `list_files` after `list_resources` answers that it is an unknown tool. It calls `open_file` only when the scope's file is not open, because Paper reads go to open files.

The adapter speaks the stdio relay that Paper's documentation now installs for agents. The `http://127.0.0.1:29979/mcp` endpoint that older Paper setups used is legacy, and the adapter does not use it.

The adapter exits with 3, which Stele reads as unavailable, in these cases:

- the relay is missing or does not complete its handshake;
- Paper answers that Desktop is not running, or that the account's weekly MCP limit is reached (Paper's free plan has one);
- Storybook or the app is unreachable for a capture that needs it.

`npx stele-ui-paper status` exits 0 when Paper answers and 3 when it does not.

Paper answers `get_screenshot` only as a JPEG. The adapter therefore asks for scale 2, decodes the JPEG, and averages each 2×2 block into one pixel. The result is a PNG at the node's size, which is judged and written as the expected image. Paper returns screenshots at most 2000 pixels wide, so a node wider than 1000 pixels, such as a 1920-wide TV screen, is taken at scale 1 and used as it is, and a scale-2 screenshot that Paper caps anyway is taken again at scale 1. A capture is an error rather than a judgement when Paper answers another image type, or an image smaller than the node even at scale 1. The adapter never calls Paper's `export`, which writes PNGs into the user's Downloads folder.

## Configuration

`stele-ui-paper.json` in the project root, all optional:

```json
{
  "storybookUrl": "http://localhost:6006",
  "appUrl": "http://localhost:4200",
  "signIn": { "path": "/api/auth/sign-in/email", "body": { "email": "{user}", "password": "{password}" }, "passwordVariable": "DEMO_PASSWORD" },
  "hide": [".TanStackRouterDevtools"],
  "busy": ".animate-pulse, [aria-busy=\"true\"]",
  "tolerances": { "component": 0.04, "screen": 0.08, "screenStructure": 0.35 },
  "thumbnails": { "width": 320 },
  "paper": { "relay": "/Applications/Paper.app/Contents/Resources/app.asar.unpacked/dist/cli-bin/darwin-arm64/paper" }
}
```

`STELE_UI_STORYBOOK_URL` and `STELE_UI_APP_URL` override the addresses. `paper.url` is reserved for a remote Paper MCP endpoint and refused until one exists. `playwright` is an optional peer dependency, needed to capture and to read story parameters from a Storybook preview. The judgement is [`@jensvansteen/stele-ui-figma`'s](../ui-figma#judgement).

## Audit

```bash
npx stele-ui-paper audit mappings/screens.json https://app.paper.design/file/<file id> \
  desktop=1440x1000,mobile=375x812 artifacts/ui/audit/screens
```

This runs the same captures for a whole mapping outside Stele, against the current design, before a mapping is approved.

## Tests

The tests replace Paper with `tests/fake-paper-relay.ts`, an executable that speaks the relay's protocol. The fake relay and the pinned Stele are the evidence. The live check, `tests/live.ts`, runs against the real Paper Desktop and only reads its fixture file:

- `STELE_UI_PAPER_LIVE_FILE` is the ID or `https://app.paper.design/file/<id>` link of a fixture file whose first artboard has a plain background and no text, in a team where the signed-in Paper user can edit;
- with `STELE_UI_PAPER_LIVE_REQUIRED=1`, an unavailable Paper fails the check instead of skipping it.

It runs only on demand, never in `pnpm test`, `pnpm verify`, or on a push or pull request. Paper's free plan allows a weekly number of MCP calls per account, and that allowance is shared with your own use of Paper.

```bash
export STELE_UI_PAPER_LIVE_FILE=<fixture file ID>
tooling/start-paper.sh                    # starts Paper if needed; exits 3 at once on the MCP limit
pnpm --filter @jensvansteen/stele-ui-paper test:live
```

In CI, `gh workflow run paper-live.yml` does the same on the self-hosted Mac runner, reading the file from the repository variable `STELE_UI_PAPER_LIVE_FILE`. When Paper cannot answer, or its MCP limit is reached, the run leaves a notice instead of a result.

## Planned screens

A screen mapping may declare `paper: {}` with its `key`, `title` and `route` before any design exists. Discovery retains it in every planned variant without a design declaration. Stele shows each gap as `missing-required` or `missing-optional` according to scope policy and emits `UI_DESIGN_MISSING` for required gaps. Add real variant references as designs become available; do not use `notApplicable` for unfinished work. The scope still needs a valid design locator and digest.
