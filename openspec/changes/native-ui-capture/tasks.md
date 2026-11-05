# Tasks

- [x] Add strict platform command configuration and isolated screenshot execution.
- [x] Integrate native captures into existing Paper/Figma render and comparison.
- [x] Document native test hooks, Maestro alternative and anchor setup.
- [x] Test success, failures, isolation and platform selection; run typecheck, tests and available lint.

Validation: focused capture/config/native tests pass (10/10); changed-package typechecks pass. Full web-capture: 15/16, with the localhost server denied by sandbox. Provider integration tests also hit localhost EPERM. Repository hook cannot acquire the pinned pnpm in the restricted offline environment. No separate lint script is configured; git diff --check passes and OpenSpec strict validation passes. No maintainer approvals are recorded.

- [x] Correct consumer plan examples for Stele rc.33 flat platform fields; verification: inspect README examples and retain existing adapter dispatch tests.

2026-11-05 rc.33 documentation follow-up: full `pnpm verify` passes, including typechecks, package tests, conformance tests, and `stele check --all` (all 10 scopes).

- [x] Preserve requested platform in Paper/Figma capture result environments; verify ios/android native hook results, explicit web, legacy fallback and error results with provider-level tests and pnpm verify.

Result environment follow-up validation: `pnpm verify` passes all 10 scopes; native-ui-capture selects and passes four tests across the native helper and both providers. No evidence levels, rationale, approvals or specification wording changed.

- [x] Check browser availability only for selected captures; verify native-only selections in mixed scopes, web/component requirements, omitted/empty capture fallback and pnpm verify.

Selected-capture preflight validation: `pnpm verify` passes all 10 scopes. Unit cases cover mixed native/web scopes, unselected scopes, components, legacy and empty requests. A Paper runRequest test runs the native subprocess with an unreachable app URL, returns matched platform=ios, and invokes no browser renderer.
