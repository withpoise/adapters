<!-- stele: spec v1 -->
## Purpose

Lets a Figma or Paper component-set scope take its members from the stories Storybook already indexes and its design links from the stories' `parameters.design`, instead of listing every component by hand.

## ADDED Requirements

### Requirement: Derive members from Storybook's index
Verification-ID: req.storybookinventory.ae1e572f4aec
`@stele/ui-figma` and `@stele/ui-paper` SHALL accept a mapping of kind `storybook` for a `component-set` scope. The mapping names:

- where Storybook's index is: the configured Storybook URL, or a built Storybook directory;
- which story titles to include and exclude, as glob patterns.

Discovery SHALL read `index.json` in version 4 or 5 and write one `story` member for each story entry the patterns select. Docs entries SHALL be left out. Each member's key SHALL be the story ID and its title the story's title and name. Members SHALL be ordered by story ID. An index in another version, or one that is not an index, SHALL fail discovery naming what was read.

#### Scenario: Write one member per selected story
Verification-ID: scn.storybookinventory.54ba0a7e87cb
- **WHEN** a fixture `index.json` holds four stories and a docs entry, and the mapping excludes one story's title
- **THEN** the inventory lists the three other stories as `story` members keyed by their story IDs and ordered by them

#### Scenario: Refuse an index it cannot read
Verification-ID: scn.storybookinventory.0d502f24ba7b
- **WHEN** the index answers version 3, or is not JSON
- **THEN** discovery fails naming the version or the address it read

### Requirement: Link stories to designs from their parameters
Verification-ID: req.storybookinventory.decdde738e0e
Discovery SHALL read each selected story's `parameters.design` in the designs addon's format. It SHALL read it from the Storybook preview, or from a parameters file the mapping names in the shape `storybook extract` writes. A single design entry SHALL be the story's design in every planned variant. In an array, an entry whose `name` is a planned variant's key SHALL be the design of that variant.

- `@stele/ui-figma` SHALL use entries whose URL is a Figma URL of the scope's file with a `node-id`.
- `@stele/ui-paper` SHALL use entries whose URL is the scope's Paper file URL, and take the node from the entry's `node`.
- An entry for another file of the same provider SHALL fail discovery, naming the story and the file.
- A story without a usable entry SHALL have no design, so that its variants are reported as missing.

#### Scenario: Link stories to Figma nodes
Verification-ID: scn.storybookinventory.c3d1ed841aef
- **WHEN** one story has a single Figma entry, one has an array with a `light` and a `dark` entry, and one has none, in a scope that plans light and dark
- **THEN** the first story's design in both variants is its node, the second's are the two named nodes, and the third lists both variants without captures or a declaration

#### Scenario: Link stories to Paper nodes
Verification-ID: scn.storybookinventory.bad67674fd97
- **WHEN** a story's design entry names the scope's Paper file URL and an artboard as its `node`
- **THEN** the story's design is that artboard, digested from Paper's read tools

#### Scenario: Refuse a link to another design file
Verification-ID: scn.storybookinventory.00dc4d18783b
- **WHEN** a story's design entry names a Figma file other than the scope's
- **THEN** discovery fails naming the story and the file

### Requirement: Let hand mappings override derived members
Verification-ID: req.storybookinventory.023a60111bdf
A storybook mapping's `members` entries, keyed by story ID, SHALL replace the derived member's design nodes, story args, viewport width, tolerance, or reasons that a variant needs no design. An entry with `skip` SHALL drop the story. An entry naming a story the index does not select SHALL fail discovery naming it.

#### Scenario: Override and skip derived members
Verification-ID: scn.storybookinventory.918cac3fec6c
- **WHEN** one entry names another node for a story, one skips a story, and one names a story the index does not have
- **THEN** discovery fails naming the unknown story, and without that entry the first story's design is the named node and the skipped story is not listed

### Requirement: Report an unavailable Storybook
Verification-ID: req.storybookinventory.f06ddef88155
A storybook mapping's discovery SHALL exit with code 3 and write no inventory when:

- Storybook's index or preview is unreachable;
- the built directory has no `index.json`;
- the parameters must be read from the preview and Playwright is not installed.

#### Scenario: Exit 3 without Storybook
Verification-ID: scn.storybookinventory.c7c0c0857d69
- **WHEN** a storybook mapping is discovered while the configured Storybook URL does not answer
- **THEN** the adapter exits with 3, writes no inventory, and names the Storybook address

### Requirement: Discover a Storybook component set through Stele
Verification-ID: req.storybookinventory.d560525f2596
A storybook mapping's inventory SHALL be accepted by the pinned Stele's own discovery.

#### Scenario: Discover stories through Stele
Verification-ID: scn.storybookinventory.5ca7b8bccbc2
- **WHEN** the pinned Stele runs `stele ui discover` on a project with a component-set scope and a storybook mapping, with a served fixture index, a parameters file, and a fake Figma API
- **THEN** the scope's discovery is current and its members are the fixture's stories with their designs
