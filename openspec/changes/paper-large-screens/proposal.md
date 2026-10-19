## Why

Paper returns `get_screenshot` images at most 2000 pixels wide. The adapter always asks for scale 2, so a node wider than 1000 pixels, such as a 1920-wide TV screen, comes back capped and every capture of it is an error. No setting changes it, so a project whose screens are TV-sized can neither pass UI verification nor archive the change through Stele.

## What Changes

- The adapter takes a node wider than 1000 pixels at scale 1 and uses that screenshot at the node's size; narrower nodes stay at scale 2 with the box filter.
- A scale-2 screenshot that Paper caps anyway is taken again at scale 1, once.
- A screenshot capped even at scale 1, or in another format than JPEG, is still an error that names it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ui-paper` (in flight, change `ui-paper`): `Capture and judge the implementation` takes wide nodes at scale 1.

## Depends on

- ui-paper
