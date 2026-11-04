# Native UI capture

## Why
Paper references work, but screen rendering requires a browser URL. Maestro currently reports journeys, not UI images. Core UI_SURFACE_MISSING and UI_CAPTURE_PRODUCER_MISSING specifically mean no bound presents/captures anchors, independent of screenshot availability. Nested native test discovery must be configured with runner folders and target paths.

## What changes
Add configurable iOS and Android screenshot commands to the shared capture implementation, preserving Paper/Figma inventories, digests, comparison and media results. No core changes or project source edits.
