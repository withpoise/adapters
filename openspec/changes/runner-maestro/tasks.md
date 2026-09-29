## 1. Shared lifecycle

- [x] 1.1 Move the environment lifecycle and group configuration into `@stele/adapter-kit` with a preparation step and a tool command; keep `@stele/runner-playwright` passing on it.

## 2. Maestro runner

- [x] 2.1 Port journey declarations and collection.
- [x] 2.2 Port the native build cache with configurable inputs, commands, product, and version commands.
- [x] 2.3 Port the simulator: choice, boot, fresh install, and recording, through configurable `simctl`.
- [x] 2.4 Run the selected journeys: bundle export and check, signing, readiness, flows with values, screenshots, JUnit failures, and the Playwright-shaped report.
- [x] 2.5 Take the simulator lock and the build before the environment and run the journey run inside it.

## 3. Verification

- [x] 3.1 Unit-test every step with fake process runners and devices.
- [x] 3.2 Run the pinned Stele's `stele test` on a project with Maestro journeys and stand-in tools.
- [x] 3.3 Anchor every requirement and planned evidence entry; the plan awaits the maintainer's approval.
