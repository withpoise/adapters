## Context

See proposal.md for why. Today:

- `@stele/ui-figma` and `@stele/ui-paper` read a project-owned mapping of kind `components` or `screens`.
- They write one member per entry. A member lists only the planned variants it has a node for.
- Capture supports only `render`. The Playwright renderer, the shared service configuration, and the capture judgement live in `@stele/web-capture`. The provider-neutral contract types and the judgement live in `@stele/adapter-kit`.

What core `design-coverage` (jensvansteen/stele#81, on `main`, to be released as 0.1.0-rc.15) gives an adapter:

- **`designs`.** An optional per-member map from variant key to a design, `{locator, selector?, digest, thumbnail?}`, or to `{notApplicable}`, for variants the member lists in `variants`.
- **Thumbnails.** A thumbnail is an image under `artifacts/ui/`, outside the inventory digest, and stripped from the approved snapshot.
- **Coverage cells.** A cell is `present`, `missing-*` when the member lists the variant without a design, or `not-applicable` when the member does not list it or declares a reason.
- **Flows.** A flow's rows are its checkpoints by `order`. They show `added`, `moved`, and `removed` members, plus a recording row, derived from the `recording` kinds the inventory plans.
- **Contract.** It is provider-neutral. Core's design decision 9 names Code Connect as the intended source of component identity, without a contract field.

The pinned Stele is rc.14. Its inventory schema has no `designs`, and its `stele ui show` has no coverage. So nothing that emits `designs` can pass conformance before the re-pin.

Paper constraints, from the `ui-paper` change:

- Paper reads go through the local relay's read tools, and the weekly MCP quota is shared with the maintainer.
- Paper keeps no versions, so the design digest is content-based.
- There are no prototype links. A page's artboards are read with `get_node_info` on the page root (`root_node_<page>`, whose `childIds` list them) and on each artboard (`name`, `worldX`, `worldY`, `width`, `height`, `isVisible`), the answer shapes the `ui-paper` change observed; `get_children` answers an unobserved shape and is not used. Screenshots use `get_screenshot`. All are already allowlisted.

## Goals / Non-Goals

**Goals:**

- Flow scopes end to end in both adapters.
- `designs` on every member, with optional thumbnails.
- Storybook-derived component sets.
- A seam for provider-owned component identity.

**Non-Goals:**

- Reading Figma Code Connect or a Paper equivalent (decision 12).
- Accessibility and interaction captures.
- Native-app flows. `@stele/runner-maestro` is a test runner, not a UI adapter.
- A design-to-design visual diff.
- Region-level links from scenarios to design nodes (core open question 6).
- Scripted interactions inside a checkpoint beyond the screen's `click` and `ready`.

## Decisions

### 1. Re-pin Stele 0.1.0-rc.15 first

Task 0.1 re-pins before any code. If rc.15 is published, it is pinned from its release with its asset hash. If not, `stele-artifact.json` pins the merge commit of jensvansteen/stele#81 or later with `"release": null`, as a64f8db did for rc.13. The pin moves to the release once it exists.

After the re-pin, the existing ui-figma, ui-paper, and kit conformance tests must pass unchanged. That shows the additive schema change broke nothing.

The re-pin checked one contract fact this plan relied on, and it failed: rc.15 rejects a variant listed with an empty kinds array ("variant mobile lists no capture kinds"), and it requests a capture for every listed variant, including missing and not-applicable ones. Its own review-snapshot fixture captures both. The plan was revised accordingly (decision 9), with the maintainer's agreement.

### 2. Where the shared pieces live

Following AGENTS.md: the kit carries provider-neutral, tool-free code, `web-capture` carries the implementation side, and each adapter carries its provider.

| Piece | Package | Why |
|---|---|---|
| `designs`/thumbnail types, `readingOrder(boxes)`, `alignFlow(variants)`, `thumbnailPng(rgba, maxWidth)` | `adapter-kit` | Pure and provider-neutral; the kit already owns pngjs and the contract types |
| Journey walk with video, Storybook index and parameters readers, override merge, `thumbnails` config field | `web-capture` | Playwright and Storybook are the implementation side both adapters share |
| Flow sources (section, page, prototype; Paper page), design locators and digests per cell, provider link rules for `parameters.design` | `ui-figma`, `ui-paper` | Provider-specific |

### 3. The flow mapping

Figma:

```json
{ "kind": "flow",
  "user": "resident@example.com",
  "sources": {
    "desktop": { "section": "12:34" },
    "mobile":  { "prototype": { "page": "0:1", "start": "Checkout (mobile)", "via": { "40:2": "40:9" } } } },
  "record": ["desktop"],
  "checkpoints": [
    { "key": "cart", "frame": "Cart", "route": "/cart", "ready": "main" },
    { "key": "payment", "frame": "Payment", "route": "/checkout/pay", "click": "Continue",
      "notApplicable": { "mobile": "Payment is the desktop sheet on mobile too." } } ] }
```

- A Figma source is `{section}`, `{page}`, or `{prototype: {page, start, via?}}`.
- A Paper source is `{page: "<pageId>"}`. Its artboards are the children of `root_node_<pageId>`.
- The checkpoint fields reuse web-capture's `ScreenImplementation` (`route`, `ready`, `click`, `tolerance`) without `user`, because one session carries the whole journey.
- `title` defaults to the frame name.
- The entrypoint is unchanged: `ref` names the mapping file. A flow scope's entrypoint kind is `web-flow`.

### 4. Canvas order is reading order, not layer order

The spec's rule is to sort by top, group into rows by the first frame's vertical centre, then go left to right. The same `readingOrder` function serves Figma sections and pages and Paper pages, over absolute boxes (Figma `absoluteBoundingBox`, Paper `worldX`/`worldY`/`width`/`height`). Ties fall back to the node ID, so the result is total and deterministic.

*Alternatives:*

- Figma's `children` order is z-order. Designers do not control it deliberately, and it differs from what they see.
- Sorting by x alone breaks multi-row boards.
- Sorting by y then x breaks rows whose tops differ by a pixel.
- Row banding by overlap is not transitive, and a tall frame can swallow a row.

The centre-of-first-frame rule is simple to explain and stable against small misalignment.

### 5. Prototypes: a linear path, branches chosen explicitly

A prototype starts at the page's `flowStartingPoints` entry, matched by name or node ID. Destinations are collected from the frame's and its descendants' `interactions` in document order. They count `NODE` actions with navigation `NAVIGATE` or `OVERLAY`. Swaps, scroll-to, back, close, and URLs are ignored.

A destination already on the path is ignored as a back link. More than one new destination fails discovery, naming the frame and its destinations, unless `via` picks one. The first new destination is not taken silently, because a navigation bar or a "Cancel" link would quietly reroute the flow.

Figma has both flow sources. Sections and pages cover teams that lay flows out spatially. Prototypes are Figma's own notion of a flow and keep branching screens out of the ordering. Paper has no prototype links, so it has only pages.

### 6. Checkpoint keys and aligning variants

Frames match mapping entries by exact name, trimmed. Frame names are what designers keep equal across a desktop and a mobile board. Unmatched frames get a slug key. They are listed rather than failing discovery, so a new design frame shows up in Stele as `added`, and its captures say what to map.

The order comes from the first planned variant with a source. Later variants insert their extra checkpoints after their predecessor. A conflicting relative order fails discovery, because Stele shows one order per flow. `alignFlow` is pure and lives in the kit.

The members' variant lists are as follows:

- a variant with the frame gets `render`, plus `recording` on the flow's last checkpoint when the variant is recorded;
- a variant with a `notApplicable` reason gets `render` and the reason, and is judged against the serving design (decision 9);
- any other planned variant gets `render` and no declaration, which is a missing design whose capture is `unavailable`.

### 7. Paper flow digest

The Paper design digest becomes the SHA-256 of canonical JSON:

`{"provider":"paper","file":…,"nodes":{…},"flows":{<variant>:[<artboardId>…]}}`

`flows` appears only for flow mappings, so the digests of existing screen and component mappings are unchanged. Order is content for a flow. Positions inside the order are not.

Figma needs nothing new: the pinned `version-id` already fixes order and content.

### 8. Checkpoint captures and the journey recording

A checkpoint render is a screen render. It uses web-capture's existing `screen` path with the flow's `user`, then the screen judgement and tolerances.

The recording is new in web-capture: `Renderer.journey({appUrl, user, viewport, steps})`.

- It opens one context with `recordVideo` at the viewport's size.
- It signs in once, then for each checkpoint it goes to the route, clicks, and waits for ready and busy.
- It closes the context to flush the WebM, moves the file under the capture's directory, and reports `video/webm`. The duration is measured from the first navigation to the last settled step.

The recording is planned on the last checkpoint only, because core keys a capture by member and variant, and the last checkpoint is where the journey completes. Its status is `matched` when every step settled. No pixel judgement applies to a video. A reviewer grades it against the flow's design source in the recording row. A step that fails is an `error` naming the checkpoint, with no media. A duration over the configured `ui.limits` recording bound (default 120 s) is an error.

*Alternative:* one recording per checkpoint. That gives N videos of overlapping journeys and N times the runtime for no extra information.

### 9. Declaring designs

Every member lists every planned variant (decision 6's cases, the same for screens, components, and stories). The cell's contents are:

- **locator:** a deep link a reviewer can open. For Figma, the scope's pinned locator with `node-id=<id with ->`. It keeps the allowed prefix and carries no credential key. For Paper, the file URL.
- **selector:** the node ID.
- **digest:** the node's position-independent digest, `designSourceDigest([node])` for Figma and `nodeDigest` for Paper. The member `sourceDigest` stays as it is.

Screens gain `notApplicable: {<variant>: reason}`. Components gain optional per-variant nodes, `figma.variants` or `paper.variants`, next to the node for every variant.

Every listed variant plans `render`: rc.15 needs at least one capture kind per listed variant, and it captures every one.

- **Not applicable:** the render is judged against the member's design in the first planned variant that has one, the design that serves it. A member without any design makes it an error.
- **Missing:** the capture is `unavailable` with "no <provider> design for variant <v>". It is never judged against a fallback design, because a mobile render against a desktop frame would be a false mismatch. `unavailable` keeps the UI verdict short of `passed` until the variant is designed, marked not applicable, or unplanned.

Screen inventories change, because unmapped planned variants now appear with `render`. The inventory digest changes once, so approvals go stale once, which core's migration note expects.

### 10. Thumbnails

`thumbnails: {"width": 320}` in `stele-ui-figma.json` or `stele-ui-paper.json` is off by default. Paper spends MCP quota per screenshot, and Figma spends image API calls.

- **Figma:** the image API at `scale = min(1, width / nodeWidth)`, cached by the pinned version like renders.
- **Paper:** `get_screenshot` at scale 1, decoded and box-reduced to the width by the kit's `thumbnailPng`.

Files are written to `artifacts/ui/thumbnails/<scope>/<member>.<variant>.png`. A thumbnail failure is logged and leaves the cell without a thumbnail. It never fails discovery, because thumbnails are display only.

### 11. Storybook inventory

Mapping:

```json
{ "kind": "storybook",
  "index": { "url": true },
  "include": ["Atoms/**"], "exclude": ["**/Playground"],
  "parameters": "preview",
  "members": { "atoms-button--primary": { "figma": { "node": "5337:1506" }, "tolerance": 0.06 },
               "atoms-button--legacy": { "skip": true } } }
```

- **`index`:** `{"url": true}` reads `<storybookUrl>/index.json`. `{"dir": "storybook-static"}` reads the built file.
- **Entries:** version 4 or 5 `entries` whose `type` is `story`. Globs match `title`. Members are `kind: "story"`, keyed by story ID, which already matches Stele's key pattern.
- **`parameters: "preview"`:** loads `iframe.html` in Playwright and reads every selected story's `parameters.design` from the preview's `extract()` (`window.__STORYBOOK_PREVIEW__`), as Storybook's own `extract` does. A built directory is served on an ephemeral local port for this.
- **`parameters: {"file": "…"}`:** reads a JSON file shaped like `storybook extract`'s output, `{stories: {<id>: {parameters}}}`. This path is browser-free, for CI and for the conformance test.
- **`parameters: "none"`:** uses only the hand mapping.
- **Design links:** the designs addon's format, `{type, url, name?}` or an array of them. ui-figma takes `figma` or `figspec` entries whose URL names the scope's file key and carries a `node-id`. ui-paper takes entries whose `url` is the scope's Paper file URL, with the node in `node`. Paper has no node deep-link form we have observed.
- **Overrides:** hand entries override field by field, and `skip` drops a story. This keeps the hand mapping authoritative where the design link is wrong or missing.
- **Capture:** a story member is captured exactly like a component: its story, without args unless overridden, at the design's width.

*Alternatives:*

- Parsing CSF files statically is fragile, because parameters are arbitrary code.
- Storybook's `index.json` carries no parameters.
- Requiring a browser at every discovery would contradict ui-figma's decision 3 for projects that can export parameters.

### 12. Code Connect: a seam, not a feature

Members come from a *member source*: an internal interface yielding `{key, kind, title, nodesByVariant, notApplicable, implementation, implementationRef?}`. There are two sources in this change, the hand mapping and Storybook.

A later `codeconnect` source could read Figma Code Connect, meaning the `*.figma.tsx` files in the repository or Figma's Dev Mode API, to derive a component set's members. It would set each member's contained `implementation` reference (`{ref, digest}` of the mapped code file) and its per-variant component nodes as `designs`. That is core decision 9's direction, and needs no core change. Paper's announced equivalent would be a `ui-paper` source of the same shape.

Two follow-ups need core first:

- **Provenance.** Stele's open question 5, whether a member records that its identity came from Code Connect.
- **Regions.** Open question 6.

Neither is built here, and no requirement names Code Connect.

## Risks / Trade-offs

- [rc.15 is not released when implementation starts] → Pin the #81 merge commit (decision 1). Conformance needs `pnpm stele:install --source`, which CI already falls back to.
- [A missing design keeps the UI verdict `unavailable` whatever the coverage policy] → Intended: Stele captures every listed variant, and only a design, a `notApplicable` reason, or unplanning the variant makes the capture meaningful.
- [Designers name frames inconsistently across variants] → Unmatched frames become their own checkpoints, visible as `added` with capture errors, rather than silently merging. Alignment conflicts fail with both variants named.
- [Prototypes with navigation chrome branch everywhere] → `via` makes the path explicit. Sections remain available.
- [Moving a frame across a row boundary reorders the flow] → Intended: the flow's order is what the canvas shows. It surfaces as `moved`, and for Paper as a new digest.
- [Playwright video is the least-tested path; CI installs no browser for `pnpm test`] → The plan adds one integration test with real Chromium (see the verification plan). It needs `playwright install chromium` in the test job, which is an open question.
- [Storybook's preview API (`__STORYBOOK_PREVIEW__.extract`) is internal and moves between majors] → It is isolated in one web-capture function. The parameters file is the stable path. The Storybook versions to support are an open question.
- [Paper quota] → Flows add one `get_node_info` per page root; each artboard's `get_node_info` is read once per run and reused for its digest. Thumbnails are opt-in.
- [Every screen inventory changes once] → Expected by core's migration note. The README says why approvals go stale after upgrading.

## Open Questions

Resolved with the maintainer:

1. **Chromium in CI.** Yes: every CI job that runs the tests installs Playwright's Chromium. On the self-hosted Mac it is already in Playwright's cache; GitHub's Linux runner downloads it with `--with-deps`. No Actions cache is added.
2. **Storybook majors.** 8 and 9. Storybook 9.1's preview still has `ready()` (the store's initialization) and `extract()` (after caching every CSF file), which the preview reader calls. Whether 9's CLI still ships `storybook extract` was not settled from its package; the parameters file shape, `{ "stories": { "<id>": { "parameters": … } } }`, is therefore documented as the adapters' own, which `extract`'s output also fits.
3. **Paper node links.** Unknown. A Paper design's locator is the scope's file URL, with the node in the selector, until Paper has a node deep link.
4. **A one-checkpoint flow** records its journey in every recorded variant, like any flow.

## Verification plan

Approved by jensvansteen on 2026-09-30, confirmed in chat. The rc.15 revision reworded three scenarios; their four entries were approved again the same day.

| Scenario | Level | Evidence ID | Placement | Rationale |
|---|---|---|---|---|
| Refuse a mapping that does not fit its scope | unit | `scn.designflows.4999dadf2893.unit` | `packages/ui-figma/tests/flow.test.ts` | Mapping and scope checks are pure over the request and the mapping file. |
| Refuse a mapping that does not fit its scope | unit | `scn.designflows.4999dadf2893.unit.2` | `packages/ui-paper/tests/flow.test.ts` | Paper parses its own source kinds, and the Paper-prototype refusal lives only there. |
| Read a section's frames row by row | unit | `scn.designflows.28f7ba101b5b.unit` | `packages/ui-figma/tests/flow.test.ts` | Reading order and frame selection are pure over a fake Figma section document. |
| Take a Paper page's artboards in reading order | unit | `scn.designflows.30bcc8ceb1be.unit` | `packages/ui-paper/tests/flow.test.ts` | The fake relay serves the page and logs calls. The risk is the tool sequence and the read-only allowlist, which the fake shows without Paper. |
| Follow a linear prototype | unit | `scn.designflows.69844502340a.unit` | `packages/ui-figma/tests/prototype.test.ts` | Path-following is pure over fake node documents with interactions. |
| Refuse a branching prototype without a choice | unit | `scn.designflows.7fd006b7cbd1.unit` | `packages/ui-figma/tests/prototype.test.ts` | The same pure traversal, with and without `via`. |
| Merge the variants' orders | unit | `scn.designflows.b8fb0c9cf3ff.unit` | `packages/adapter-kit/tests/flow.test.ts` | Alignment is a pure kit function shared by both adapters. |
| Refuse variants that disagree on the order | unit | `scn.designflows.232f3972d5bf.unit` | `packages/adapter-kit/tests/flow.test.ts` | The conflict check is part of the same pure function. |
| Discover a frame the mapping does not implement | unit | `scn.designflows.e6bbb902cdea.unit` | `packages/ui-figma/tests/flow.test.ts` | Discovery and capture with a fake Figma API and a fake renderer. The risk is the slug key and the capture error. |
| Report a reordered Paper flow | unit | `scn.designflows.6b16d77e473f.unit` | `packages/ui-paper/tests/digest.test.ts` | The digest is pure over node answers and the ordered artboard lists. The capture error goes through the fake design source. |
| Judge each checkpoint at its variant | unit | `scn.designflows.17e0873cfff0.unit` | `packages/ui-figma/tests/flow.test.ts` | Fake renders and a fake renderer. The judgement is the kit's. |
| Judge each checkpoint at its variant | unit | `scn.designflows.17e0873cfff0.unit.2` | `packages/ui-paper/tests/flow.test.ts` | Paper's capture path differs (JPEG expected images, design-digest check), so it needs its own proof. |
| Record the journey in the recorded variants | unit | `scn.designflows.99d23eb8b34e.unit` | `packages/ui-figma/tests/flow.test.ts` | Planning the recording on the last checkpoint, and the walk order, need only a fake renderer that records its steps. |
| Record the journey in the recorded variants | integration | `scn.designflows.99d23eb8b34e.integration` | `packages/web-capture/tests/journey.test.ts` | Distinct risk: Playwright's `recordVideo` really writes a WebM after the context closes, with a measured duration. Only real Chromium against a local HTTP server shows that. |
| Report a journey that stops | unit | `scn.designflows.f7bd8635ea92.unit` | `packages/web-capture/tests/journey.test.ts` | A fake page whose ready selector never appears. The error and the absent media are in-process results. |
| Discover a flow through Stele | integration | `scn.designflows.e299bce02f54.integration` | `packages/ui-figma/tests/conformance.test.ts` | The contract with the real pinned Stele (orders, the recording row in `ui show`), with a fake Figma API. |
| Discover a flow through Stele | integration | `scn.designflows.e299bce02f54.integration.2` | `packages/ui-paper/tests/conformance.test.ts` | The same contract through the Paper adapter and the fake relay, whose digest now includes flows. |
| Write flow inventories and results that match Stele's schemas | unit | `scn.designflows.5d2598192344.unit` | `packages/ui-figma/tests/conformance.test.ts` | In-process schema validation against the pinned schemas. |
| Write flow inventories and results that match Stele's schemas | unit | `scn.designflows.5d2598192344.unit.2` | `packages/ui-paper/tests/conformance.test.ts` | The same for Paper's inventory and result. |
| Declare present, not-applicable, and missing designs | unit | `scn.designcoveragedata.c836dd37079b.unit` | `packages/ui-figma/tests/adapter.test.ts` | Inventory output from a fake Figma API. The locator, selector, and digest are pure. |
| Declare present, not-applicable, and missing designs | unit | `scn.designcoveragedata.c836dd37079b.unit.2` | `packages/ui-paper/tests/adapter.test.ts` | Paper's locator and node digest differ, so they need their own proof with the fake design source. |
| Attach thumbnails only when configured | unit | `scn.designcoveragedata.f945efbc05c2.unit` | `packages/ui-figma/tests/thumbnails.test.ts` | The fake Figma API counts image requests, and PNG sizes are read in process. |
| Attach thumbnails only when configured | unit | `scn.designcoveragedata.f945efbc05c2.unit.2` | `packages/ui-paper/tests/thumbnails.test.ts` | The fake relay counts screenshots, and the JPEG-to-PNG box reduction is Paper's own. |
| Show a coverage matrix from an adapter's inventory | integration | `scn.designcoveragedata.a9811e7a12c2.integration` | `packages/ui-figma/tests/conformance.test.ts` | Only the real pinned Stele (rc.15) proves that it accepts the cells and classifies them as intended. |
| Show a coverage matrix from an adapter's inventory | integration | `scn.designcoveragedata.a9811e7a12c2.integration.2` | `packages/ui-paper/tests/conformance.test.ts` | The same with Paper's file-URL locators and the fake relay. |
| Write one member per selected story | unit | `scn.storybookinventory.54ba0a7e87cb.unit` | `packages/web-capture/tests/storybook.test.ts` | The index reader and selection are pure over a fixture `index.json`. |
| Refuse an index it cannot read | unit | `scn.storybookinventory.0d502f24ba7b.unit` | `packages/web-capture/tests/storybook.test.ts` | Same reader, with bad fixtures. |
| Link stories to Figma nodes | unit | `scn.storybookinventory.c3d1ed841aef.unit` | `packages/ui-figma/tests/storybook.test.ts` | Figma's link rules over a fixture parameters file and a fake Figma API. |
| Link stories to Paper nodes | unit | `scn.storybookinventory.bad67674fd97.unit` | `packages/ui-paper/tests/storybook.test.ts` | Paper's link rule over a fixture parameters file and the fake design source. |
| Refuse a link to another design file | unit | `scn.storybookinventory.00dc4d18783b.unit` | `packages/ui-figma/tests/storybook.test.ts` | A pure check over the parameters. |
| Override and skip derived members | unit | `scn.storybookinventory.918cac3fec6c.unit` | `packages/web-capture/tests/storybook.test.ts` | The override merge is shared and pure. |
| Exit 3 without Storybook | unit | `scn.storybookinventory.c7c0c0857d69.unit` | `packages/ui-figma/tests/storybook.test.ts` | An unreachable local port stands for Storybook, through `runRequest`'s exit code, as the existing exit-3 tests do. |
| Discover stories through Stele | integration | `scn.storybookinventory.5ca7b8bccbc2.integration` | `packages/ui-figma/tests/conformance.test.ts` | The real pinned Stele with a served fixture index, a parameters file, and the fake Figma API. The risk is the `story` kind and the members in Stele's contract. |
