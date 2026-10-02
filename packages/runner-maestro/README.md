# @jensvansteen/stele-runner-maestro

A [Stele](https://github.com/jensvansteen/stele) runner for React Native journeys with [Maestro](https://maestro.mobile.dev) on the iOS simulator. Stele runs Maestro journeys as `playwright` batches: a journey is a `test(title, { flow })` call in a `.spec.ts` file that carries the `@verifies` anchor and names a Maestro flow, and the runner hands Stele a Playwright-shaped report with each flow's recording as an attachment.

Install it from GitHub Packages with the `.npmrc` that the [repository README](../../README.md#install) describes: `pnpm add -D @jensvansteen/stele-runner-maestro`. Its command keeps the name `stele-runner-maestro`.

```ts
// e2e/journeys/favorites.spec.ts
import { test } from "@jensvansteen/stele-runner-maestro/journey";

// @verifies scn.favorites.3c9a1e5d7b20.e2e
test("Favorites — save a product, see it listed, and remove it", { flow: "04-favorites" });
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

An example shop app's setup, as configuration:

```json
{
  "artifacts": "../artifacts/e2e",
  "retainVariable": "STELE_E2E_RETAIN",
  "simulator": { "name": "iPhone 17", "lock": "../.stele/locks/ios-simulator" },
  "app": {
    "id": "com.example.shop.dev",
    "root": "../apps/shop-mobile",
    "nativeInputs": ["app.config.ts", "plugins", "package.json", "../../patches"],
    "lockfile": { "path": "../../pnpm-lock.yaml", "importer": "apps/shop-mobile" },
    "recipe": "simulator-release-1",
    "cache": "../.stele/mobile-builds",
    "buildEnv": { "APP_ENV": "development", "CI": "1", "SKIP_UPLOADS": "1" },
    "build": [
      ["pnpm", "exec", "expo", "prebuild", "--platform", "ios", "--clean"],
      ["xcodebuild", "-quiet", "-workspace", "ios/ShopDev.xcworkspace", "-scheme", "ShopDev", "-configuration", "Release",
       "-sdk", "iphonesimulator", "-destination", "generic/platform=iOS Simulator", "-derivedDataPath", "ios/build",
       "CODE_SIGN_IDENTITY=-", "CODE_SIGN_STYLE=Manual", "DEVELOPMENT_TEAM=", "PROVISIONING_PROFILE_SPECIFIER="]
    ],
    "product": "ios/build/Build/Products/Release-iphonesimulator/ShopDev.app",
    "bundle": {
      "command": ["pnpm", "exec", "expo", "export:embed", "--platform", "ios", "--dev", "false", "--reset-cache",
                  "--entry-file", "index.js", "--bundle-output", "{app}/main.jsbundle", "--assets-dest", "{app}"],
      "values": { "EXPO_PUBLIC_API_URL": "{env:SHOP_API_URL}", "EXPO_PUBLIC_SESSION_PREFIX": "shop-{env:SHOP_RUN_ID}" },
      "env": { "NODE_ENV": "production" }
    },
    "ready": { "command": ["curl", "-sf", "{env:SHOP_API_URL}/health"], "timeoutSeconds": 600 }
  },
  "flowEnv": { "APP_ID": "{appId}", "MAILBOX_URL": "{env:SHOP_MAILBOX_URL}" },
  "groups": [
    {
      "id": "shop-mobile-favorites",
      "files": ["apps/shop-mobile/features/favorites/journeys/*.spec.ts"],
      "flows": "apps/shop-mobile/features/favorites/flows",
      "environment": { "wrap": ["pnpm", "--dir", "..", "stack:test", "--run-id", "{runId}", "--seed", "seeds/shop",
                                "--retention", "{retention}", "--"] }
    }
  ]
}
```

- `{env:NAME}` reads a variable of the environment and refuses one that is not set; `{appId}` is `app.id`; `{app}` is the app being prepared. The batch placeholders `{runId}`, `{group}`, `{retention}`, `{runDir}`, and `{configDir}` work in commands and `env`.
- `maestro`, `simctl` (default `["xcrun", "simctl"]`), and `codesign` run from several folders, so they are programs on the `PATH` or absolute paths. `SIMULATOR_UDID` or `SIMULATOR_NAME` choose the simulator; otherwise the booted one, otherwise `simulator.name`.
- `app.versionCommands` (default `xcodebuild -version`) and `app.recipe` are part of the build key.

## Contract

The runner implements Stele's test runner contract (`fixtures/test-runner/v1` in the Stele package) with Maestro instead of Playwright: it accepts exactly Stele's arguments, selects journeys by Stele's title pattern as Playwright's `--grep` would, and writes a report of the shape Stele reads. Its conformance test runs Stele's own `stele test` on a project with Maestro journeys, with stand-ins for the build, `simctl`, `codesign`, the bundle export, and Maestro.

Seeded from a pilot project's own Maestro wrapper scripts; the project keeps only its configuration.
