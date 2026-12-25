# @jensvansteen/stele-runner-playwright

A [Stele](https://github.com/withpoise/poise) runner for Playwright journeys that only mean something inside a disposable environment, such as a Docker Compose stack with seeded data. Stele runs it as the command of a `playwright` runner entry; for each batch it finds the group that owns the selected file, starts the group's environment, runs exactly the selected file and titles with Playwright's JSON reporter, keeps the evidence, removes the environment, and hands Stele the report.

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
      "id": "shop-checkout",
      "files": ["apps/shop/features/checkout/**/journeys/**/*.spec.ts"],
      "playwrightConfig": "apps/shop/playwright.config.ts",
      "env": { "E2E_GROUP_ID": "{group}", "E2E_ARTIFACT_DIR": "{runDir}" },
      "environment": {
        "wrap": ["pnpm", "--dir", "..", "stack:test", "--run-id", "{runId}", "--seed", "seeds/shop",
                 "--retention", "{retention}", "--"]
      },
      "timeoutSeconds": 1800
    }
  ]
}
```

- `groups[].files` are globs relative to the configuration's folder. A file pattern that matches no group's file, or files of several groups, is refused: each batch runs in exactly one environment.
- `environment.wrap` is a command the Playwright command is appended to: it starts the environment, runs its caller, and removes the environment, like a project's `stack:test … --`. Or give `setup` and `teardown` commands instead: `setup` may write `{runDir}/environment.json`, a JSON object of variables such as discovered URLs, which Playwright receives.
- Placeholders in commands and `env`: `{runId}` (such as `stele-shop-checkout-20260929t120000-ab12cd34`), `{group}`, `{retention}` (`cleanup` or `retain-on-failure`), `{runDir}` (the run's evidence folder), `{configDir}`.
- The evidence of a run is `<artifacts>/<run id>/<group>/`: Playwright's `report.json`, its `test-results/` with videos, traces, and screenshots as Playwright's configuration records them, `environment.json` when setup wrote one, and `run.json` with the steps and exit codes.

## Retention

Stele runs one batch after another, and a kept environment would hold ports the next batch needs, so the environment is removed after every batch, passed or failed. Set the `retainVariable` (default `STELE_RUNNER_RETAIN`) to `1` to keep a failed one for inspection: a wrapping command receives `retain-on-failure` as `{retention}`, and `teardown` is skipped after a failure.

## Contract

The runner implements Stele's test runner contract (`fixtures/test-runner/v1` in the Stele package): it accepts exactly the arguments Stele appends, refuses any other, writes Playwright's report to `PLAYWRIGHT_JSON_OUTPUT_FILE`, and exits with Playwright's exit code, the environment's when it failed to start, or `130` when interrupted. Its conformance test runs Stele's own `stele test` on the contract's fixture project.

Seeded from a pilot project's own Playwright wrapper scripts; the project keeps only its configuration.

## Optional outcome reporting

Poise can run Playwright directly using a project's own installation. The public
CLI needs no private runner or adapter kit for that setup. Use this runner when
the tests also need a managed environment.

For individual journey outcomes, use a build of this runner that includes the
companion reporter change. The released `0.1.3` runner only supports the ordinary
JSON report. A development build can have the same version as the last release,
so check the source revision before testing a local archive.

A trusted caller can append a final `--reporter=json,/absolute/path/to/reporter.mjs`
argument in place of `--reporter=json`. Playwright loads that local module
alongside its JSON reporter. Only a single companion is accepted. The caller
provides the module and its output destination. Use the same filesystem for
the caller and the runner, or mount both paths when wrapping the command.
The runner still hands back the normal JSON report, attachments and exit code.
