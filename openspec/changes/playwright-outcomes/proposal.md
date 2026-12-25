## Why

Poise needs to identify what the selected browser tests observed without editing those tests.

## What Changes

Allow the caller to supply an absolute local Playwright reporter alongside JSON. Keep the existing batch selection, lifecycle and evidence files.

## Impact

Only clients opting into a second reporter use this extension. The caller interprets observations and is responsible for trusting the reporter.
