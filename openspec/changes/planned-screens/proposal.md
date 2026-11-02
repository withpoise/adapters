## Why

Screens without any design must remain visible during planning. Invalid plans and absent UI plans must explain why visual changes cannot be shown.

## What Changes

Paper and Figma screen mappings SHALL accept an empty design object and report the member with every planned variant and no design declaration. Nonempty invalid design references SHALL remain invalid.

## Capabilities

### New Capabilities

- planned-screens: planned screen discovery and review.

## Impact

Local implementation, regression tests and documentation. Contracts remain owned by Stele core; consumers use their pinned artifact.

## Sources

- Source: none jensvs feature request supplied in the task, 2 November 2026.
