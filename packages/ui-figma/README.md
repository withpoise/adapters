# @jensvansteen/stele-ui-figma

A [Stele](https://github.com/jensvansteen/stele) UI adapter with [Figma](https://www.figma.com) as the design provider. It discovers a scope's members from a project-owned mapping and a pinned Figma file version, renders the implementation side (a Storybook story for a component, a screen of the running app at the variant's viewport), and judges each capture against the Figma render. Stele never compares pixels; this adapter decides `matched` or `mismatched`.

Install it from GitHub Packages with the `.npmrc` that the [repository README](../../README.md#install) describes: `pnpm add -D @jensvansteen/stele-ui-figma`. Its command keeps the name `stele-ui-figma`.

```json
// stele.config.json
{ "ui": {
    "providers": { "figma": { "allowedPrefixes": ["https://www.figma.com/design/SteleExampleDesignKey1/"] } },
    "adapter": { "command": ["npx", "stele-ui-figma"] } } }
```

## Scopes

- **Design**: `design.locator` is a Figma design URL that pins a version, `https://www.figma.com/design/<key>/<name>?version-id=<version>`, and `design.digest` is the SHA-256 of that locator string. The adapter refuses an unpinned locator or a digest that is not the locator's. Move the pin deliberately when the design changes: the members' source digests change and the mapping approval goes stale.
- **Entrypoint**: `kind` is `storybook` for a component set, `web-app` for a surface set, and `web-flow` for a flow; `ref` names the mapping file. A mapping of the wrong kind for its scope (a flow mapping for a surface set, say) fails discovery.
- **Variants**: a component set usually has one variant; a screen set or a flow plans viewports, such as `desktop` 1440×1000 and `mobile` 375×812.

## Mappings

```json
{ "kind": "components", "members": [
  { "key": "button-primary-md", "title": "Button — primary, md",
    "figma": { "node": "12:4", "set": "12:0", "setName": "Buttons", "variant": "Type=Primary, Size=md" },
    "code": { "component": "Button", "file": "src/components/button.tsx" },
    "story": { "id": "atoms-button--playground", "args": { "variant": "primary", "size": "md", "children": "Label" } } } ] }
```

```json
{ "kind": "screens", "members": [
  { "key": "orders", "title": "Orders", "route": "/orders", "routeFile": "apps/web/src/routes/orders.tsx",
    "user": "shopper@example.com", "figma": { "desktop": "2:1", "mobile": "2:2" }, "ready": "main", "click": "Open" } ] }
```

A member's `tolerance` overrides the default for it. A component's `figma.variants` names another node for a planned variant, such as `{ "dark": "12:9" }`.

## Designs per variant

Every member lists every planned variant with a `render`, and declares its design per variant in `designs`, which Stele turns into its design coverage matrix:

- **A node**: the variant is judged against it, and its design is the pinned locator deep-linked to the node (`…?version-id=42&node-id=2-1`), the node ID as selector, and the node's position-independent digest.
- **A reason**: `"notApplicable": { "mobile": "One card at every width." }` on a member declares that the variant needs no design of its own. It is judged against the member's design in the first planned variant that has one.
- **Neither**: the design is missing. The variant's capture is `unavailable` ("no figma design for variant tablet"), never judged against another variant's design, until the variant gets a design or a reason, or is no longer planned.

Adapters before 1.1.0 listed only the variants a member had a frame for, so upgrading changes every inventory once, and each mapping approval goes stale for the human to approve the coverage they now see.

## Flows

A flow mapping lets the design order a flow scope's checkpoints and says where each is in the running app:

```json
{ "kind": "flow", "user": "shopper@example.com",
  "sources": { "desktop": { "section": "10:0" },
               "mobile": { "prototype": { "page": "0:1", "start": "Checkout (mobile)", "via": { "40:2": "40:9" } } } },
  "record": ["desktop"],
  "checkpoints": [
    { "key": "cart", "frame": "Cart", "route": "/cart", "ready": "main" },
    { "key": "payment", "frame": "Payment", "route": "/checkout/pay", "click": "Continue",
      "notApplicable": { "mobile": "The payment sheet is the same." } } ] }
```

- **A section or a page** gives its visible frames in reading order: sorted by top edge, a frame joins the current row while its top is above the vertical centre of the row's first frame, rows go top to bottom and each row left to right, with the node ID breaking ties. Moving a frame changes the flow only when it changes that order.
- **A prototype** gives the frames its navigate and overlay connections reach from the named flow starting point (by name or node ID), from the frame and anything inside it. A link back to a frame already on the path is ignored. A frame with two new destinations fails discovery, naming them, until `via` chooses one for that frame.
- **Checkpoints** are keyed by the entry whose `frame` is the design frame's name, else by the name itself (`Gift Card` becomes `gift-card`). A frame no entry implements is still a checkpoint; its captures are errors naming the missing route. The first planned variant with a source sets the order; a later variant inserts the checkpoints it adds after their predecessor, and two variants that order shared checkpoints differently fail discovery.
- **Captures**: each checkpoint is rendered like a screen, signed in as the flow's `user`. In each variant `record` lists, the last checkpoint also plans a `recording`: one browser session at the variant's viewport walks every checkpoint in order and writes a WebM video (`matched` when every checkpoint was reached, an error naming the first that was not, and an error over 120 s).

## Storybook component sets

A storybook mapping takes a component set's members from Storybook itself:

```json
{ "kind": "storybook", "index": { "url": true },
  "include": ["Atoms/**"], "exclude": ["**/Playground"],
  "parameters": "preview",
  "members": { "atoms-button--primary": { "figma": { "node": "12:4" }, "tolerance": 0.06 },
               "atoms-button--legacy": { "skip": true } } }
```

- `index` reads `index.json` (version 4 or 5) from `storybookUrl`, or `{ "dir": "storybook-static" }` from a built Storybook. Each story entry the title globs select becomes a `story` member keyed by its story ID; docs entries never do.
- Each story's `parameters.design`, in the designs addon's format, links its design: a single entry for every variant, or entries whose `name` is a variant key. Entries whose `url` is a Figma URL of the scope's file with a `node-id` count; a link to another Figma file fails discovery.
- `parameters` is `"preview"` (read with Playwright from the Storybook preview; a built directory is served locally for it), `{ "file": "stories.json" }` (the shape `storybook extract` writes, `{ "stories": { "<id>": { "parameters": … } } }`, no browser needed), or `"none"`.
- `members` overrides a derived story field by field: `figma`, `args`, `viewportWidth`, `tolerance`, `notApplicable`, `title`, or `skip`. An override for a story the index does not select fails discovery.
- An unreachable Storybook, a directory without `index.json`, or a preview without Playwright exits with 3.

## Thumbnails

`"thumbnails": { "width": 320 }` in the configuration attaches a PNG thumbnail, no wider than `width`, to every declared design, under `artifacts/ui/thumbnails/`. They come from Figma's image API at the scale that fits and are cached with the pinned version. Thumbnails are display only: they change no digest, and a failed one is logged and left out. Without the setting, discovery requests no image.

## Component identity from Code Connect (later)

Members come from a member source: a hand mapping, a flow, or Storybook. Figma Code Connect already maps components to code, so a later source can derive a component set's members from it, with the mapped code file as each member's `implementation` and its per-variant component nodes as `designs`, without a change to Stele's contract. It is not built yet.

## Configuration

`stele-ui-figma.json` in the project root, all optional:

```json
{
  "storybookUrl": "http://localhost:6006",
  "appUrl": "http://localhost:4200",
  "signIn": { "path": "/api/auth/sign-in/email", "body": { "email": "{user}", "password": "{password}" }, "passwordVariable": "DEMO_PASSWORD" },
  "hide": [".TanStackRouterDevtools", ".tsqd-parent-container"],
  "busy": ".animate-pulse, [aria-busy=\"true\"]",
  "tolerances": { "component": 0.04, "screen": 0.08, "screenStructure": 0.35 },
  "thumbnails": { "width": 320 },
  "cache": "artifacts/ui/cache/figma"
}
```

`STELE_UI_STORYBOOK_URL` and `STELE_UI_APP_URL` override the addresses. The Figma token comes from `FIGMA_TOKEN`, or the file `FIGMA_ENV_FILE` names (default `~/.config/stele/figma.env`, one `FIGMA_TOKEN=…` line); it is sent as a header only. Without a token, or with Storybook or the app unreachable for a capture, the adapter exits with 3, which Stele reads as unavailable. `playwright` is an optional peer dependency, needed to capture and to read story parameters from a Storybook preview.

## Judgement

Both images are flattened on white and laid top-left on a common canvas; pixelmatch compares them at a per-pixel threshold of 0.05, and the mismatch is measured over the content area (pixels that are not background: white for a component, the design's page colour for a screen).

| Member | Matched when |
| --- | --- |
| Component | ≤ 4 % of content pixels differ, and the size is within 10 % or 4 px of the design's |
| Screen | ≤ 8 % of content pixels differ, and ≤ 35 % of edges are unmatched (Sobel edges, 3 px slack) |

The diff image carries the pixel ratio (`metric: mismatched-pixel-ratio`), the actual image the edge ratio (`metric: unmatched-edge-ratio`).

## Audit

```bash
npx stele-ui-figma audit mappings/screens.json 'https://www.figma.com/design/<key>/<name>?version-id=<version>' \
  desktop=1440x1000,mobile=375x812 artifacts/ui/audit/screens
```

runs the same captures for a whole mapping outside Stele, before a mapping is approved.

Seeded from a pilot project's own UI adapter; the project keeps only its mappings and configuration.

## Planned screens

A screen mapping may declare `figma: {}` with its `key`, `title` and `route` before any design exists. Discovery retains it in every planned variant without a design declaration. Stele shows each gap as `missing-required` or `missing-optional` according to scope policy and emits `UI_DESIGN_MISSING` for required gaps. Add real variant references as designs become available; do not use `notApplicable` for unfinished work. The scope still needs a valid design locator and digest.
