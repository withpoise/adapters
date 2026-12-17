## Why

Paper rejects the retired JSX format argument and singular node lookup, blocking discovery before it can compute a design digest.

## What Changes

Use the current node lookup and inline JSX requests. Check request keys in the fake relay and compare the fixture digest with 0.1.2.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `paper-mcp-tools` adds the current measured-node read contract.

## Depends on

- paper-mcp-tools
- ui-paper
