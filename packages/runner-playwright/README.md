# @jensvansteen/stele-runner-playwright

A [Stele](https://github.com/jensvansteen/stele) runner for Playwright journeys that only mean something inside a disposable environment, such as a Docker Compose stack with seeded data. Stele runs it as the command of a `playwright` runner entry; for each batch it finds the group that owns the selected file, starts the group's environment, runs exactly the selected file and titles with Playwright's JSON reporter, keeps the evidence, removes the environment, and hands Stele the report.

Install it from GitHub Packages with the `.npmrc` that the [repository README](../../README.md#install) describes: `pnpm add -D @jensvansteen/stele-runner-playwright`. Its command keeps the name `stele-runner-playwright`.

```json
// stele.config.json
{ "runners": [{ "runner": "playwright", "match": ["e2e/apps/**/journeys/**/*.spec.ts"],
    "command": ["npx", "stele-runner-playwright", "--config", "e2e/stele-runner-playwright.json"] }] }
```

Without `--config`, the runner looks for `stele-runner-playwright.json` from the batch's folder upwards.

## Configuration

```json
{
  "artifacts": "../artifacts/e2e",
  "playwright": ["pnpm", "exec", "playwright", "test"],
  "retainVariable": "STELE_E2E_RETAIN",
  "groups": [
    {
      "id": "admin-authentication",
      "files": ["apps/admin/features/authentication/**/journeys/**/*.spec.ts"],
      "playwrightConfig": "apps/admin/playwright.config.ts",
      "env": { "E2E_GROUP_ID": "{group}", "E2E_ARTIFACT_DIR": "{runDir}" },
      "environment": {
        "wrap": ["pnpm", "--dir", "..", "bootstrap:test", "--run-id", "{runId}", "--profile", "base",
                 "--scenario", "seeds/admin", "--retention", "{retention}", "--caller-timeout", "1800", "--"]
      },
      "timeoutSeconds": 1800
    }
  ]
}
```

- `groups[].files` are globs relative to the configuration's folder. A file pattern that matches no group's file, or files of several groups, is refused: each batch runs in exactly one environment.
- `environment.wrap` is a command the Playwright command is appended to: it starts the environment, runs its caller, and removes the environment, like the Coloc platform's `bootstrap:test … --`. Or give `setup` and `teardown` commands instead: `setup` may write `{runDir}/environment.json`, a JSON object of variables such as discovered URLs, which Playwright receives.
- Placeholders in commands and `env`: `{runId}` (such as `stele-admin-authentication-20260929t120000-ab12cd34`), `{group}`, `{retention}` (`cleanup` or `retain-on-failure`), `{runDir}` (the run's evidence folder), `{configDir}`.
- The evidence of a run is `<artifacts>/<run id>/<group>/`: Playwright's `report.json`, its `test-results/` with videos, traces, and screenshots as Playwright's configuration records them, `environment.json` when setup wrote one, and `run.json` with the steps and exit codes.

## Retention

Stele runs one batch after another, and a kept environment would hold ports the next batch needs, so the environment is removed after every batch, passed or failed. Set the `retainVariable` (default `STELE_RUNNER_RETAIN`) to `1` to keep a failed one for inspection: a wrapping command receives `retain-on-failure` as `{retention}`, and `teardown` is skipped after a failure.

## Contract

The runner implements Stele's test runner contract (`fixtures/test-runner/v1` in the Stele package): it accepts exactly the arguments Stele appends, refuses any other, writes Playwright's report to `PLAYWRIGHT_JSON_OUTPUT_FILE`, and exits with Playwright's exit code, the environment's when it failed to start, or `130` when interrupted. Its conformance test runs Stele's own `stele test` on the contract's fixture project.

Seeded from the Coloc Housing platform's `e2e/tooling/stele-playwright.mts`, `stele-selection.ts`, `stele-run.ts`, and `run-group.ts`; the platform keeps only its configuration.
