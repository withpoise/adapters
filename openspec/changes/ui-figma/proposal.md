## Why

The Coloc pilot verified its web design system and screens against Figma with a project-owned UI adapter: a Figma REST provider, Storybook and running-app capture, and a pixel and edge judgement (jensvansteen/stele#60, #46). Every project with Figma designs would rebuild it; its project-specific parts, the mappings, the service addresses, and the sign-in, are configuration.

## What Changes

- Add `@stele/ui-figma` with the command `stele-ui-figma --request <path>`: discovery writes one inventory member per mapping entry, digested position-independently from its nodes in a pinned Figma file version; capture renders the story or screen at the variant, judges it against the Figma render with the kit's judgement and configurable tolerances, and writes the expected, actual, and diff images; missing tokens or services exit with 3.
- `stele-ui-figma audit` runs the captures of a whole mapping outside Stele.
- Configuration in an optional `stele-ui-figma.json`, and `FIGMA_API_URL` for a proxy or test double.
- Prove it against Stele's schemas and by running the pinned Stele's `stele ui discover` with a fake Figma API.

## Capabilities

### New Capabilities

- `ui-figma`: Verifying UI against Figma designs for Stele.

### Modified Capabilities

None.

## Impact

- New package `@stele/ui-figma`, with an optional peer dependency on `playwright`.
