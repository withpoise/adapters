<!-- stele: spec v1 -->
## Purpose

Lets Stele show which members of a Figma or Paper UI scope have a design in each planned variant, by having the adapters declare each member's design per variant, with optional thumbnails, in the inventories they discover.

## ADDED Requirements

### Requirement: Declare each member's design per variant
Verification-ID: req.designcoveragedata.3785b7237b9a
`@stele/ui-figma` and `@stele/ui-paper` SHALL list every planned variant on every inventory member: screens, components, stories, and checkpoints. Every listed variant SHALL plan a `render`, because Stele requires at least one capture kind per listed variant and captures each of them. Each variant SHALL be one of three cases.

**The mapping or the design gives the member a node in the variant.** The render is judged against that node, and `designs` declares:

- the locator: for Figma, the scope's pinned locator with the node's `node-id`; for Paper, the scope's file URL;
- the node ID as the selector;
- the digest of the node, the same position-independent digest the member's source digest is built from.

**The mapping gives a reason that the variant needs no design of its own.** `designs` declares `notApplicable` with that reason. The render SHALL be judged against the member's design in the first planned variant that has one, the design that serves this variant too. A member with no design in any variant SHALL make that capture an error naming the member.

**Neither.** The variant has no declaration, so that Stele reports the design as missing. Its render SHALL be reported as `unavailable` with the reason "no <provider> design for variant <variant>", and SHALL never be judged against another variant's design.

A component mapping MAY name a node per variant in addition to its node for every variant.

#### Scenario: Declare present, not-applicable, and missing designs
Verification-ID: scn.designcoveragedata.c836dd37079b
- **WHEN** a screen mapping plans desktop, tablet, and mobile, and names a desktop frame and a reason that mobile needs no design of its own, once with each adapter
- **THEN** the screen lists all three variants: desktop with a render and a design whose locator starts with the scope's locator, whose selector is the frame's node ID, and whose digest is the frame's; mobile with a render and the reason as `notApplicable`, whose capture is judged against the desktop frame; and tablet with a render and no declaration, whose capture is `unavailable` naming the provider and tablet

### Requirement: Attach thumbnails outside the digests
Verification-ID: req.designcoveragedata.56346c25cd7d
When the adapter's configuration sets `thumbnails`, discovery SHALL do the following for each declared design:

- write a PNG no wider than the configured width under `artifacts/ui/thumbnails/`;
- reference it from the design with its digest, media type, byte size, and pixel size.

Figma thumbnails SHALL come from Figma's image API at a reduced scale. Paper thumbnails SHALL come from Paper's screenshot, reduced with the box filter. Thumbnails SHALL change no source digest and no design digest. Without the setting, discovery SHALL request no image for thumbnails.

#### Scenario: Attach thumbnails only when configured
Verification-ID: scn.designcoveragedata.f945efbc05c2
- **WHEN** one scope is discovered with and without `thumbnails` set to 64 pixels, once with each adapter
- **THEN** only the first discovery requested images and references a PNG at most 64 pixels wide for each declared design, and the two inventories are equal apart from the thumbnails

### Requirement: Show design coverage through Stele
Verification-ID: req.designcoveragedata.b62cbe019f2a
The inventories of both adapters, with their design declarations and thumbnails, SHALL be accepted by the pinned Stele's own discovery, so that Stele derives its design coverage from them.

#### Scenario: Show a coverage matrix from an adapter's inventory
Verification-ID: scn.designcoveragedata.a9811e7a12c2
- **WHEN** the pinned Stele runs `stele ui discover` and then `stele ui show --phase plan --json` on a project with a screen scope whose mapping yields a present, a not-applicable, and a missing design, once with the Figma adapter and a fake Figma API and once with the Paper adapter and a fake Paper relay
- **THEN** the discovery is current, and the scope's design coverage shows the three cells as present with their locator, not-applicable with the reason, and missing
