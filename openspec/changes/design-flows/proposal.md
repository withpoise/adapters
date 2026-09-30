## Why

Stele core now derives a design coverage matrix per UI scope and shows flows as ordered checkpoint strips with a recording row (jensvansteen/stele#81, `design-coverage`, released in 0.1.0-rc.15). `@stele/ui-figma` and `@stele/ui-paper` cannot feed either: they map only screens and components, never declare a design per member and variant, and plan no recordings. Their component mappings are also written by hand, although most design systems already list their stories in Storybook and link each story to its design with the designs addon's `parameters.design`.

## What Changes

- **Re-pin Stele 0.1.0-rc.15**, whose inventory schema accepts per-variant `designs` and whose `stele ui show` derives design coverage.
- **Flow mappings** (`kind: "flow"`) in both adapters. The design orders a flow scope's checkpoints:
  - a Figma section or page, or a Paper page, gives its visible frames or artboards in reading order;
  - a Figma prototype gives the frames its connections reach from a starting point.
  
  Each checkpoint maps to a route and state of the running app, like a screen. Each variant is captured as a render per checkpoint. A variant the mapping records also gets one Playwright video of the whole journey as a `recording` capture.
- **Design coverage data**:
  - every inventory member lists every planned variant;
  - each variant declares its design (a locator, the node as selector, and the node's position-independent digest), or a `notApplicable` reason from the mapping, or nothing, which Stele reports as missing;
  - optional PNG thumbnails come from Figma's image API or Paper's screenshot and stay out of every digest.
- **Storybook inventory**: a `storybook` mapping derives a component set's members from Storybook's `index.json`, served or built. It reads each story's design link from `parameters.design`, either through the Storybook preview or from an extracted parameters file. Hand-written entries override derived members.
- **Code Connect**: only a seam and a documented follow-up (design.md). Nothing reads Code Connect yet.

No existing mapping kind changes meaning. Screen and component inventories gain `designs`, and screens gain their unmapped planned variants with no captures. Their inventory digests therefore change once, and existing mapping approvals go stale, as the core contract intends.

## Capabilities

### New Capabilities

- `design-flows`: Flow scopes in the Figma and Paper adapters: checkpoints ordered by the design, variant alignment, checkpoint renders, and journey recordings.
- `design-coverage-data`: The per-variant design declarations and thumbnails the Figma and Paper adapters write into inventories for Stele's design coverage.
- `storybook-inventory`: Component-set members derived from Storybook's index, with design links from story parameters and hand-mapped overrides.

### Modified Capabilities

None. `ui-figma` and `ui-paper` are still unarchived changes. This change adds behavior beside them in new capabilities, as core's `design-coverage` did, so no delta conflicts with theirs.

## Impact

- `packages/adapter-kit`:
  - the `designs` and thumbnail types in the UI contract;
  - the reading-order function;
  - a PNG thumbnail reducer.
- `packages/web-capture`:
  - the journey walk with video recording;
  - Storybook's index and parameter readers;
  - the `thumbnails` configuration field.
- `packages/ui-figma` and `packages/ui-paper`: flow and storybook mappings, flow ordering, design declarations, thumbnails, and recording captures. The Paper design digest also covers a flow's artboard order.
- `stele-artifact.json` and `.stele/`: re-pinned to 0.1.0-rc.15.
- The READMEs of the three packages. No new runtime dependency: Playwright stays an optional peer, needed for capture and for reading parameters from a Storybook preview.
