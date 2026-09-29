# @stele/ui-figma

A [Stele](https://github.com/jensvansteen/stele) UI adapter with [Figma](https://www.figma.com) as the design provider. It discovers a scope's members from a project-owned mapping and a pinned Figma file version, renders the implementation side (a Storybook story for a component, a screen of the running app at the variant's viewport), and judges each capture against the Figma render. Stele never compares pixels; this adapter decides `matched` or `mismatched`.

```json
// stele.config.json
{ "ui": {
    "providers": { "figma": { "allowedPrefixes": ["https://www.figma.com/design/k5vPlsiL0SB46JiL4mNBPz/"] } },
    "adapter": { "command": ["npx", "stele-ui-figma"] } } }
```

## Scopes

- **Design**: `design.locator` is a Figma design URL that pins a version, `https://www.figma.com/design/<key>/<name>?version-id=<version>`, and `design.digest` is the SHA-256 of that locator string. The adapter refuses an unpinned locator or a digest that is not the locator's. Move the pin deliberately when the design changes: the members' source digests change and the mapping approval goes stale.
- **Entrypoint**: `kind` is `storybook` for a component set and `web-app` for a surface set; `ref` names the mapping file.
- **Variants**: a component set has one variant; a screen set plans viewports, such as `desktop` 1440×1000 and `mobile` 375×812, and a screen member names a frame per variant it has a design for.

## Mappings

```json
{ "kind": "components", "members": [
  { "key": "button-primary-md", "title": "Button — primary, md",
    "figma": { "node": "5337:1506", "set": "5337:1493", "setName": "Button (Main)", "variant": "Type=Primary, Size=md" },
    "code": { "component": "Button", "file": "packages/ui/src/atoms/button/index.tsx" },
    "story": { "id": "atoms-button--playground", "args": { "variant": "primary", "size": "md", "children": "Label" } } } ] }
```

```json
{ "kind": "screens", "members": [
  { "key": "rents", "title": "Rents", "route": "/rents", "routeFile": "apps/web/src/routes/rents.tsx",
    "user": "resident@example.com", "figma": { "desktop": "2:1", "mobile": "2:2" }, "ready": "main", "click": "Open" } ] }
```

A member's `tolerance` overrides the default for it.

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
  "cache": "artifacts/ui/cache/figma"
}
```

`STELE_UI_STORYBOOK_URL` and `STELE_UI_APP_URL` override the addresses. The Figma token comes from `FIGMA_TOKEN`, or the file `FIGMA_ENV_FILE` names (default `~/.config/stele/figma.env`, one `FIGMA_TOKEN=…` line); it is sent as a header only. Without a token, or with Storybook or the app unreachable for a capture, the adapter exits with 3, which Stele reads as unavailable. `playwright` is an optional peer dependency, needed only to capture.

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

Seeded from the Coloc Housing platform's `e2e/tooling/stele-ui/`; the platform keeps only its mappings and configuration.
