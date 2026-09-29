<!-- stele: spec v1 -->
## ADDED Requirements

### Requirement: Pin the design
Verification-ID: req.uifigma.82750f25e76d

The adapter SHALL accept a scope only with the `figma` provider, a Figma design URL whose `version-id` pins the file version, and a design digest that is the SHA-256 of that locator; a scope without a pinned version SHALL fail discovery, and a capture of a scope whose digest is not its locator's SHALL be an error.

#### Scenario: Refuse an unpinned or forged locator
Verification-ID: scn.uifigma.02a717ad530f

- **WHEN** a scope's locator has no `version-id`, or its digest is not the locator's
- **THEN** discovery fails naming the version, and the capture is an error naming the digest

### Requirement: Discover a scope from its mapping
Verification-ID: req.uifigma.030ff307ca3d

Discovery SHALL write the scope's inventory with one member per entry of the mapping its entrypoint names: a `component` for a component mapping and a `screen` for a screen mapping, with a render for each planned variant the member has a design for, and a source digest of its Figma nodes that ignores where a frame sits on its page and changes when its content or size changes.

#### Scenario: Write one member per mapping entry
Verification-ID: scn.uifigma.146111ca1682

- **WHEN** a screen mapping has one member with a desktop frame and one with desktop and mobile frames
- **THEN** the inventory lists both screens with those variants and a source digest each, with the pinned version as its revision

#### Scenario: Digest a member position-independently
Verification-ID: scn.uifigma.3b0a9cd56f28

- **WHEN** a frame moves on its page, its label changes, or it is resized
- **THEN** its digest stays the same only for the move

#### Scenario: Discover through Stele
Verification-ID: scn.uifigma.dddf965f3445

- **WHEN** the pinned Stele runs `stele ui discover` on a project with a Figma component set and this adapter, with a fake Figma API
- **THEN** the scope's discovery is current

### Requirement: Capture and judge the implementation
Verification-ID: req.uifigma.c210537910fa

Capture SHALL render a component's story in Storybook, or a screen of the running app at the variant's viewport signed in as the member's user, judge it against the Figma render of the member's node with the kit's judgement and the configured or member tolerance, and write the expected, actual, and diff images with the pixel and edge ratios, so that the result validates against Stele's schema.

#### Scenario: Judge stories and screens
Verification-ID: scn.uifigma.1747d794a359

- **WHEN** one story and one screen render like their designs and another of each does not
- **THEN** the first two are matched, the other two mismatched with their diffs, and each screen was opened as its user at its viewport

#### Scenario: Write results that match Stele's schemas
Verification-ID: scn.uifigma.5ab72291ea73

- **WHEN** the adapter discovers and captures a component set
- **THEN** its inventory and result validate against Stele's schemas

### Requirement: Report an unavailable provider
Verification-ID: req.uifigma.b8e6472a0a1e

The adapter SHALL exit with code 3 and write no result when no Figma token is configured, when Figma refuses the token, or when Storybook or the app is unreachable for a capture that needs it.

#### Scenario: Exit 3 without a token or a service
Verification-ID: scn.uifigma.9ae3a6ff0875

- **WHEN** no token is configured, or Storybook is unreachable for a component capture
- **THEN** the adapter exits with 3 and names what is unavailable
