<!-- stele: spec v1 -->
## MODIFIED Requirements

### Requirement: Capture and judge the implementation
Verification-ID: req.uipaper.6e04be1ba8e7

Capture SHALL render a component's story in Storybook, or a screen of the running app at the variant's viewport signed in as the member's user, judge it against Paper's screenshot of the member's node with the kit's judgement and the configured or member tolerance, and write the expected, actual, and diff images as PNGs with the pixel and edge ratios, so that the result validates against Stele's schema. Paper answers screenshots only as JPEGs, so the adapter SHALL take the screenshot at scale 2 and reduce it to the node's size with a box filter. Paper returns screenshots at most 2000 pixels wide, so for a node wider than 1000 pixels the adapter SHALL take the screenshot at scale 1 and use it at the node's size, and when Paper caps a scale-2 screenshot anyway the adapter SHALL take it again at scale 1. A Paper screenshot in another format than JPEG, or whose decoded size at scale 1 is not the node's, SHALL make the capture an error that names it.

#### Scenario: Judge stories and screens
Verification-ID: scn.uipaper.5f43791146ad

- **WHEN** one story and one screen render like their Paper nodes and another of each does not
- **THEN** the first two are matched, the other two mismatched with their diffs, and each screen was opened as its user at its viewport

#### Scenario: Report a render it cannot judge
Verification-ID: scn.uipaper.7f79a718537b

- **WHEN** Paper answers a screenshot in another format than JPEG, or smaller than the node even at scale 1 because it capped the image
- **THEN** the capture is an error naming the image type or both sizes, with no judgement

#### Scenario: Capture a screen wider than Paper's scale-2 screenshot
Verification-ID: scn.uipaper.565f214cc13d

- **WHEN** a member's Paper node is a 1920 by 1080 TV screen, and another node's scale-2 screenshot comes back capped
- **THEN** the TV screen's expected image is Paper's scale-1 screenshot at 1920 by 1080 from one call, and the other node's is taken again at scale 1 and judged

#### Scenario: Write results that match Stele's schemas
Verification-ID: scn.uipaper.818c10df2d83

- **WHEN** the adapter discovers and captures a component set
- **THEN** its inventory and result validate against Stele's schemas
