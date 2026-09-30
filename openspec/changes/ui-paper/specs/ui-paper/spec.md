<!-- stele: spec v1 -->
## Purpose

Lets a Stele project verify its web implementation against designs in Paper: the adapter discovers a UI scope's members from a project-owned mapping of Paper nodes and judges Storybook stories and running-app screens against Paper's renders of them.

## ADDED Requirements

### Requirement: Pin the design by its content
Verification-ID: req.uipaper.3d53df04113f

The adapter SHALL accept a scope only with the `paper` provider and a locator that is a Paper file URL, `https://app.paper.design/file/<file id>` optionally followed by `/<page id>`. Because Paper keeps no file versions, the design digest SHALL be the SHA-256 of the content of every node the scope's mapping names, which `stele-ui-paper digest <locator> <mapping>` prints. A capture of a scope whose current design digest differs from the planned one SHALL be an error that reports the current digest and names both, without judging the implementation against the changed design.

#### Scenario: Refuse a scope that is not a Paper file
Verification-ID: scn.uipaper.0257bba2d31f

- **WHEN** a scope names another provider, or its locator is not a Paper file URL
- **THEN** discovery fails and the capture is an error, each naming the provider or the locator

#### Scenario: Report a design changed since its plan
Verification-ID: scn.uipaper.56f2e8e48746

- **WHEN** a node the mapping names is edited in Paper after the plan recorded the design digest
- **THEN** each capture of the scope is an error that reports the new digest and names the planned one, and `stele-ui-paper digest` prints the new digest

### Requirement: Discover a scope from its mapping
Verification-ID: req.uipaper.daadb23d639a

Discovery SHALL write the scope's inventory with one member per entry of the mapping its entrypoint names: a `component` for a component mapping and a `screen` for a screen mapping, with a render for each planned variant the member has a Paper node for, and a source digest of the member's nodes that changes when their content or size changes but not when a node moves on the canvas. Discovery SHALL write the inventory even when the design digest differs from the planned one, and name both digests in its log.

#### Scenario: Write one member per mapping entry
Verification-ID: scn.uipaper.fb6cc6a13893

- **WHEN** a screen mapping has one member with a desktop artboard and one with desktop and mobile artboards
- **THEN** the inventory lists both screens with those variants and a source digest each

#### Scenario: Digest a member position-independently
Verification-ID: scn.uipaper.b0a5f85f95cf

- **WHEN** an artboard moves on the canvas, its text changes, or it is resized
- **THEN** its member's source digest stays the same only for the move

#### Scenario: Discover through Stele
Verification-ID: scn.uipaper.1b370c81baa6

- **WHEN** the pinned Stele runs `stele ui discover` on a project with a Paper component set and this adapter, with a fake Paper relay
- **THEN** the scope's discovery is current

### Requirement: Capture and judge the implementation
Verification-ID: req.uipaper.6e04be1ba8e7

Capture SHALL render a component's story in Storybook, or a screen of the running app at the variant's viewport signed in as the member's user, judge it against Paper's screenshot of the member's node with the kit's judgement and the configured or member tolerance, and write the expected, actual, and diff images as PNGs with the pixel and edge ratios, so that the result validates against Stele's schema. Paper answers screenshots only as JPEGs, so the adapter SHALL take the screenshot at scale 2 and reduce it to the node's size with a box filter. A Paper screenshot in another format than JPEG, or whose decoded size is not twice the node's, SHALL make the capture an error that names it.

#### Scenario: Judge stories and screens
Verification-ID: scn.uipaper.5f43791146ad

- **WHEN** one story and one screen render like their Paper nodes and another of each does not
- **THEN** the first two are matched, the other two mismatched with their diffs, and each screen was opened as its user at its viewport

#### Scenario: Report a render it cannot judge
Verification-ID: scn.uipaper.7f79a718537b

- **WHEN** Paper answers a screenshot in another format than JPEG, or smaller than twice the node because it capped the image
- **THEN** the capture is an error naming the image type or both sizes, with no judgement

#### Scenario: Write results that match Stele's schemas
Verification-ID: scn.uipaper.818c10df2d83

- **WHEN** the adapter discovers and captures a component set
- **THEN** its inventory and result validate against Stele's schemas

#### Scenario: Discover and capture a live Paper design
Verification-ID: scn.uipaper.5cca33b1d353

- **WHEN** Paper Desktop runs with a fixture file of one artboard, and the implementation renders a page of the artboard's size and background
- **THEN** the pinned Stele's discovery of the scope is current, a second discovery yields the same source digests, and the capture is matched against Paper's own screenshot

### Requirement: Read Paper through a read-only MCP endpoint
Verification-ID: req.uipaper.133cc0ba787f

The adapter SHALL reach Paper through one MCP endpoint: by default Paper Desktop's relay, started as `<relay> mcp` over stdio, with the relay path taken from `STELE_UI_PAPER_RELAY`, else the configuration, else the path inside the Paper app bundle on macOS. It SHALL complete the MCP handshake before calling tools, call only Paper's read tools and `open_file` for a file Paper does not have open, and refuse to send any other tool call.

#### Scenario: Speak MCP through the configured relay
Verification-ID: scn.uipaper.065c5b0bdb25

- **WHEN** `STELE_UI_PAPER_RELAY` names a relay that serves a design file
- **THEN** the adapter starts it with `mcp`, initializes the session, and discovers the file's nodes through it

#### Scenario: Call only Paper's read tools
Verification-ID: scn.uipaper.f0295eaa623b

- **WHEN** a discovery and a capture run against a relay that records its calls, and code asks the endpoint for a write tool
- **THEN** the relay received only read tools, and the write tool was refused before it was sent

### Requirement: Report an unavailable provider
Verification-ID: req.uipaper.98599a73cfae

The adapter SHALL exit with code 3 and write no result when the relay is missing or does not complete the handshake, when the relay reports that Paper Desktop is not running or that the account's Paper MCP usage limit is reached, or when Storybook or the app is unreachable for a capture that needs it. `stele-ui-paper status` SHALL exit with 0 when Paper answers a read tool and with 3 otherwise.

#### Scenario: Exit 3 without Paper Desktop or a service
Verification-ID: scn.uipaper.b29fe12cfdf9

- **WHEN** the relay path does not exist, the relay answers that Paper Desktop is not running, or Storybook is unreachable for a component capture
- **THEN** the adapter exits with 3, writes no result, and names what is unavailable, and `stele-ui-paper status` exits with 3 for the missing relay and the stopped Paper Desktop
