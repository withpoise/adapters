## Why

A pilot project's browser journeys only mean something inside a disposable stack with seeded data, so the project wrapped Stele's `playwright` runner in a script that mapped the selected file to a journey group, ran it inside the project's stack command, kept the evidence, and handed Stele Playwright's report (jensvansteen/stele#60). Every such project would write the same wrapper; the project-specific parts are configuration.

## What Changes

- Add `@stele/runner-playwright` with the command `stele-runner-playwright [--config <file>]`: it reads Stele's arguments strictly, finds the one configured group whose files include the selected file, starts the group's environment (a wrapping command, or setup and teardown commands whose variables reach Playwright), runs exactly the selected file and titles with Playwright's JSON reporter and outputs in the run's evidence folder, removes the environment unless a retain variable keeps a failed one, and copies the report to `PLAYWRIGHT_JSON_OUTPUT_FILE`.
- Configuration in `stele-runner-playwright.json`, read strictly, with placeholders for the run ID, group, retention, run folder, and configuration folder.
- Prove it against Stele's test runner contract by running the pinned Stele's `stele test` on the contract's fixture project.

## Capabilities

### New Capabilities

- `runner-playwright`: Running Playwright journeys for Stele in a disposable environment.

### Modified Capabilities

None.

## Impact

- New package `@stele/runner-playwright`, with an optional peer dependency on `@playwright/test`.
