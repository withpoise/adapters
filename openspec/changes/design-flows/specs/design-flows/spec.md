<!-- stele: spec v1 -->
## Purpose

Lets a Stele flow scope whose design lives in Figma or Paper take its ordered checkpoints from the design, and capture each checkpoint and a recording of the whole journey in the running web app.

## ADDED Requirements

### Requirement: Map a flow scope to its design
Verification-ID: req.designflows.1ba27307eb8d
`@stele/ui-figma` and `@stele/ui-paper` SHALL accept a mapping of kind `flow` for a `flow` scope, and only for one. The mapping names:

- a design source for each planned variant it covers;
- the flow's user;
- the variants to record;
- one entry per implemented checkpoint, with the design frame's name, its route, and optionally a ready selector, a button or link to activate, a tolerance, and a reason per variant that needs no design.

A Figma source is a section, a page, or a prototype starting point. A Paper source is a page. Discovery SHALL fail, naming the problem, when:

- a flow mapping is used for another scope kind, or a screens or components mapping for a flow scope;
- a source names a variant the scope does not plan;
- a source is of a kind the provider does not have.

#### Scenario: Refuse a mapping that does not fit its scope
Verification-ID: scn.designflows.4999dadf2893
- **WHEN** a flow mapping is discovered for a surface-set scope, a screens mapping for a flow scope, or a flow mapping names a source for an unplanned variant or a Paper prototype
- **THEN** discovery fails and names the scope and mapping kinds, the variant, or the source kind

### Requirement: Order checkpoints by their place on the canvas
Verification-ID: req.designflows.e090fe6590c6
When a variant's source is a Figma section or page, or a Paper page, its checkpoints SHALL be the visible frames directly inside it (Paper's artboards), in reading order:

1. Sort the frames by top edge, then left edge, then node ID.
2. The first frame opens a row. Each next frame joins the current row when its top edge is above the vertical centre of the row's first frame; otherwise it opens a new row.
3. Rows follow top to bottom. Inside a row, frames go by left edge, then top edge, then node ID.

Hidden frames, nested sections, and nodes that are not frames SHALL be left out. Moving a frame SHALL change the inventory only when it changes the reading order.

#### Scenario: Read a section's frames row by row
Verification-ID: scn.designflows.28f7ba101b5b
- **WHEN** a Figma section holds five frames in two rows whose tops differ by a few pixels within each row, and a hidden frame
- **THEN** the checkpoints are the five visible frames, row by row and left to right, and moving one frame within its place in that order leaves the inventory unchanged

#### Scenario: Take a Paper page's artboards in reading order
Verification-ID: scn.designflows.30bcc8ceb1be
- **WHEN** a Paper page holds three visible artboards and a hidden one
- **THEN** the checkpoints are the three visible artboards in reading order, read with Paper's read tools only

### Requirement: Follow a Figma prototype from its starting point
Verification-ID: req.designflows.669f2da7882f
When a variant's source is a Figma prototype, its checkpoints SHALL be the frames reached from the named flow starting point, by name or node ID, by following navigate and overlay actions from the frame and its descendants. The frames SHALL be in the order of the path:

- A destination already on the path is a back link and SHALL be ignored.
- A frame with no new destination ends the path.
- A frame with more than one new destination SHALL fail discovery, naming the frame and its destinations, unless the mapping's `via` chooses the destination for that frame.

#### Scenario: Follow a linear prototype
Verification-ID: scn.designflows.69844502340a
- **WHEN** a prototype's starting frame links to a second frame, which links to a third and back to the first
- **THEN** the checkpoints are the three frames in that order

#### Scenario: Refuse a branching prototype without a choice
Verification-ID: scn.designflows.7fd006b7cbd1
- **WHEN** a frame on the path links to two frames not yet on it, first without and then with a `via` entry for that frame
- **THEN** the first discovery fails naming the frame and both destinations, and the second follows the chosen destination

### Requirement: Key checkpoints and align the variants
Verification-ID: req.designflows.aa4e2736cff6
A checkpoint's key SHALL be the key of the mapping entry whose frame name matches the design frame's name. Without such an entry, the key SHALL be the frame name in lowercase with every run of other characters than letters and digits replaced by one hyphen. Two frames of one source with the same key SHALL fail discovery.

The flow's order SHALL be the order of the first planned variant that has a source. Each later variant, in plan order, SHALL insert the checkpoints it adds right after their predecessor in that variant, or first when they have none. Two variants that order shared checkpoints differently SHALL fail discovery, naming both variants.

A design frame with no mapping entry SHALL still be a checkpoint. Its captures SHALL be errors that name the missing route. The inventory's checkpoint members SHALL carry orders 1, 2, … and list every planned variant, a variant without the checkpoint's frame as a missing design.

#### Scenario: Merge the variants' orders
Verification-ID: scn.designflows.b8fb0c9cf3ff
- **WHEN** the desktop source orders Cart, Payment, and Receipt, and the mobile source orders Cart, Menu, and Payment
- **THEN** the checkpoints are cart, menu, payment, and receipt in that order, menu lists desktop with a render and no design, and receipt lists mobile with a render and no design

#### Scenario: Refuse variants that disagree on the order
Verification-ID: scn.designflows.232f3972d5bf
- **WHEN** the desktop source orders Cart before Payment and the mobile source orders Payment before Cart
- **THEN** discovery fails naming both variants and both checkpoints

#### Scenario: Discover a frame the mapping does not implement
Verification-ID: scn.designflows.e6bbb902cdea
- **WHEN** a source holds a frame named "Gift Card" that no mapping entry names
- **THEN** the inventory lists a checkpoint `gift-card` at its place, and each of its render captures is an error naming the missing route

### Requirement: Pin a Paper flow by its order and content
Verification-ID: req.designflows.77565e8b0db3
For a Paper flow scope, the design digest SHALL cover, per variant source, the ordered list of its checkpoint artboards and each artboard's content digest. `stele-ui-paper digest` SHALL print it for a flow mapping, so that reordering, adding, or removing an artboard, or editing one, makes each capture of the scope an error until the plan records the new digest. Moving an artboard without changing the reading order SHALL NOT change the digest.

#### Scenario: Report a reordered Paper flow
Verification-ID: scn.designflows.6b16d77e473f
- **WHEN** two artboards of a Paper flow's page swap places after the plan recorded its digest, and another moves within its place in the order
- **THEN** `stele-ui-paper digest` prints a new digest only for the swap, and each capture after the swap is an error that names the planned and the current digest

### Requirement: Capture checkpoints and record the journey
Verification-ID: req.designflows.eff9df900984
Each checkpoint's render capture SHALL open its route in the running app, signed in as the flow's user, at the variant's viewport. It SHALL activate the entry's button or link and wait for its ready selector. It SHALL then judge the result against the render of the checkpoint's frame in that variant, with the kit's screen judgement and the entry's or configured tolerance.

In each variant the mapping records, the flow's last checkpoint SHALL plan a `recording`. Its capture SHALL walk every checkpoint of the variant in order, in one signed-in browser session at the variant's viewport, and write a WebM video with its duration. The recording SHALL be `matched` when the walk reached every checkpoint, and an error naming the first checkpoint it did not reach otherwise. A recording longer than Stele's recording limit SHALL be an error naming the limit.

#### Scenario: Judge each checkpoint at its variant
Verification-ID: scn.designflows.17e0873cfff0
- **WHEN** two checkpoints of a desktop and mobile flow render like their frames and one does not
- **THEN** the two are matched and the third mismatched with its diff, and each was opened as the flow's user at its variant's viewport

#### Scenario: Record the journey in the recorded variants
Verification-ID: scn.designflows.99d23eb8b34e
- **WHEN** a three-checkpoint flow records only its desktop variant
- **THEN** only the last checkpoint's desktop variant plans a recording, and its capture is matched with a WebM video whose duration is reported, after visiting the three routes in order in one session

#### Scenario: Report a journey that stops
Verification-ID: scn.designflows.f7bd8635ea92
- **WHEN** the second checkpoint's ready selector never appears during a recording
- **THEN** the recording capture is an error naming the second checkpoint, and no video is referenced

### Requirement: Keep to Stele's flow contract
Verification-ID: req.designflows.88d38762b983
Both adapters' flow inventories and capture results SHALL validate against the pinned Stele's schemas and be accepted by its own discovery.

#### Scenario: Discover a flow through Stele
Verification-ID: scn.designflows.e299bce02f54
- **WHEN** the pinned Stele runs `stele ui discover` on a project with a flow scope and a flow mapping, once with the Figma adapter and a fake Figma API and once with the Paper adapter and a fake Paper relay
- **THEN** each scope's discovery is current, and `stele ui show --json` lists its checkpoints in the design's order with the recording row

#### Scenario: Write flow inventories and results that match Stele's schemas
Verification-ID: scn.designflows.5d2598192344
- **WHEN** each adapter discovers a flow and captures its renders and recording
- **THEN** its inventory and result validate against the pinned Stele's schemas
