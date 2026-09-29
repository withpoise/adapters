## 1. Runner

- [x] 1.1 Read `stele-runner-playwright.json` strictly, found by `--config` or from the batch's folder upwards.
- [x] 1.2 Map Stele's file pattern to one group and build the exact Playwright command.
- [x] 1.3 Run the group's wrapping or setup-and-teardown environment with retention, keep the evidence per run, and hand Stele the report.

## 2. Verification

- [x] 2.1 Unit-test the configuration and the batch lifecycle with a fake process runner.
- [x] 2.2 Run the pinned Stele's `stele test` on its test runner fixture project with this runner.
- [x] 2.3 Anchor every requirement and planned evidence entry; the plan awaits the maintainer's approval.
