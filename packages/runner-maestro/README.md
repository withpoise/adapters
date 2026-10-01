# @jensvansteen/stele-runner-maestro

A [Stele](https://github.com/jensvansteen/stele) runner for React Native journeys with [Maestro](https://maestro.mobile.dev) on the iOS simulator. Stele runs Maestro journeys as `playwright` batches: a journey is a `test(title, { flow })` call in a `.spec.ts` file that carries the `@verifies` anchor and names a Maestro flow, and the runner hands Stele a Playwright-shaped report with each flow's recording as an attachment.

Install it from GitHub Packages with the `.npmrc` that the [repository README](../../README.md#install) describes: `pnpm add -D @jensvansteen/stele-runner-maestro`. Its command keeps the name `stele-runner-maestro`.

```ts
// e2e/journeys/door-lock.spec.ts
import { test } from "@jensvansteen/stele-runner-maestro/journey";

// @verifies scn.doorlock.f4ffd5ba9248.e2e
test("Door key — the locks, the access code and its reset", { flow: "12-door-lock" });
```

```json
// stele.config.json
{ "runners": [{ "runner": "playwright", "match": ["e2e/apps/mobile/**/journeys/**/*.spec.ts"],
    "command": ["npx", "stele-runner-maestro", "--config", "e2e/stele-runner-maestro.json"] }] }
```

## What a batch does

1. Takes the machine's simulator (one batch at a time, across processes) and the app's simulator build, cached under `app.cache` by a key of its native inputs, so a long first build never holds an environment. Older builds are pruned.
2. Starts the group's environment, as [`@jensvansteen/stele-runner-playwright`](../runner-playwright) does (`wrap`, or `setup` and `teardown`, with retention on failure).
3. Inside it: copies the build, exports the JavaScript bundle with the environment's values and checks each value is in it, signs the app again, installs it afresh, waits until `app.ready` succeeds, and runs each selected journey's flow while recording the simulator.
4. Writes a Playwright-shaped report with the recordings and screenshots as attachments, and hands it to Stele.

## Configuration

The Coloc Housing platform's setup, as configuration:

```json
{
  "artifacts": "../artifacts/e2e",
  "retainVariable": "STELE_E2E_RETAIN",
  "simulator": { "name": "iPhone 17", "lock": "../.coloc/locks/ios-simulator" },
  "app": {
    "id": "com.colochousing.coloccommunity.dev",
    "root": "../apps/community-mobile",
    "nativeInputs": ["app.config.ts", "plugins", "package.json", "../../patches"],
    "lockfile": { "path": "../../pnpm-lock.yaml", "importer": "apps/community-mobile" },
    "recipe": "simulator-release-1",
    "cache": "../.coloc/mobile-builds",
    "buildEnv": { "APP_ENV": "development", "CI": "1", "SENTRY_DISABLE_AUTO_UPLOAD": "true" },
    "build": [
      ["pnpm", "exec", "expo", "prebuild", "--platform", "ios", "--clean"],
      ["xcodebuild", "-quiet", "-workspace", "ios/ColocDev.xcworkspace", "-scheme", "ColocDev", "-configuration", "Release",
       "-sdk", "iphonesimulator", "-destination", "generic/platform=iOS Simulator", "-derivedDataPath", "ios/build",
       "CODE_SIGN_IDENTITY=-", "CODE_SIGN_STYLE=Manual", "DEVELOPMENT_TEAM=", "PROVISIONING_PROFILE_SPECIFIER="]
    ],
    "product": "ios/build/Build/Products/Release-iphonesimulator/ColocDev.app",
    "bundle": {
      "command": ["pnpm", "exec", "expo", "export:embed", "--platform", "ios", "--dev", "false", "--reset-cache",
                  "--entry-file", "index.js", "--bundle-output", "{app}/main.jsbundle", "--assets-dest", "{app}"],
      "values": { "EXPO_PUBLIC_PLATFORM_API_URL": "{env:COLOC_API_URL}", "EXPO_PUBLIC_AUTH_COOKIE_PREFIX": "coloc-{env:COLOC_RUN_ID}" },
      "env": { "NODE_ENV": "production" }
    },
    "ready": { "command": ["curl", "-sf", "-X", "POST", "{env:COLOC_API_URL}/api/rpc/users/getAppVersionPolicy",
                           "-H", "content-type: application/json", "-d", "{\"json\":{\"platform\":\"IOS\"}}"], "timeoutSeconds": 600 }
  },
  "flowEnv": { "APP_ID": "{appId}", "MAILCATCHER_URL": "{env:COLOC_MAILCATCHER_URL}" },
  "groups": [
    {
      "id": "community-mobile-door-lock",
      "files": ["apps/community-mobile/features/door-lock/journey-groups/community-mobile-door-lock/journeys/*.spec.ts"],
      "flows": "apps/community-mobile/features/door-lock/journey-groups/community-mobile-door-lock/flows",
      "environment": { "wrap": ["pnpm", "--dir", "..", "bootstrap:test", "--run-id", "{runId}", "--profile", "base",
                                "--retention", "{retention}", "--caller-timeout", "3600", "--"] }
    }
  ]
}
```

- `{env:NAME}` reads a variable of the environment and refuses one that is not set; `{appId}` is `app.id`; `{app}` is the app being prepared. The batch placeholders `{runId}`, `{group}`, `{retention}`, `{runDir}`, and `{configDir}` work in commands and `env`.
- `maestro`, `simctl` (default `["xcrun", "simctl"]`), and `codesign` run from several folders, so they are programs on the `PATH` or absolute paths. `SIMULATOR_UDID` or `SIMULATOR_NAME` choose the simulator; otherwise the booted one, otherwise `simulator.name`.
- `app.versionCommands` (default `xcodebuild -version`) and `app.recipe` are part of the build key.

## Contract

The runner implements Stele's test runner contract (`fixtures/test-runner/v1` in the Stele package) with Maestro instead of Playwright: it accepts exactly Stele's arguments, selects journeys by Stele's title pattern as Playwright's `--grep` would, and writes a report of the shape Stele reads. Its conformance test runs Stele's own `stele test` on a project with Maestro journeys, with stand-ins for the build, `simctl`, `codesign`, the bundle export, and Maestro.

Seeded from the Coloc Housing platform's `e2e/tooling/run-maestro.mts`, `stele-maestro.mts`, and `e2e/runners/maestro*.ts`; the platform keeps only its configuration.
