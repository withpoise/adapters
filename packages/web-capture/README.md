# @jensvansteen/stele-web-capture

The implementation side of Stele's web UI adapters, shared by [`@jensvansteen/stele-ui-figma`](../ui-figma) and [`@jensvansteen/stele-ui-paper`](../ui-paper): a component rendered by its Storybook story, or a screen of the running app at a variant's viewport, signed in as a user, judged against the design provider's image with [`@jensvansteen/stele-adapter-kit`](../adapter-kit)'s judgement.

- `Renderer` drives Chromium with Playwright, loaded on the first capture (`playwright` is an optional peer dependency).
- `parseWebCaptureConfig` reads the fields every web adapter's configuration shares: `storybookUrl`, `appUrl` (overridden by `STELE_UI_STORYBOOK_URL` and `STELE_UI_APP_URL`), `signIn`, `hide`, `busy`, and `tolerances`. An adapter adds its provider's fields.
- `unreachableService` names Storybook or the app when a capture needs one that does not answer; the adapter then exits with 3.
- `renderImplementation` renders a member's story or screen, and `judgeCapture` judges it against the design image and writes the expected, actual, and diff images.
- `recordJourney` walks a flow's checkpoints in one session with `Renderer.journey` and writes the WebM video as a `recording` capture.
- Members come from member sources (`DesignMember`, `inventoryMember`): hand mappings, `buildFlow` for a flow mapping whose design orders its checkpoints, and `storyMembers` for Storybook's `index.json` with `parameters.design` read by `readStoryDesigns`. `inventoryMember` lists every planned variant and declares each variant's design, reason, or nothing.
- The configuration's `thumbnails` field asks for design thumbnails no wider than its `width`.

The judgement and its tolerances are documented in [`@jensvansteen/stele-ui-figma`](../ui-figma#judgement).

## Native iOS and Android screens (Paper or Figma)

In `stele-ui-paper.json` (or `stele-ui-figma.json`), configure platform hooks:

```json
{
  "nativeCapture": {
    "ios": { "command": ["bash", "scripts/capture-ios.sh"], "cwd": ".", "timeoutMs": 300000 },
    "android": { "command": ["bash", "scripts/capture-android.sh"], "cwd": ".", "timeoutMs": 300000 }
  }
}
```

Keep the existing `kind: "screens"` mapping: `route` is the native checkpoint
name (for example `/sign-in`), and `paper` still maps variant keys to artboards.
With Stele **0.1.0-rc.33 or later**, set `platform` directly on each native
variant in `ui-verification-plan.json`, or on its scope's `defaults`:

```json
{
  "defaults": { "platform": "ios", "theme": "light" },
  "variants": [
    { "key": "ios-light" },
    { "key": "android-light", "platform": "android" }
  ]
}
```

A variant's platform overrides the default. Stele resolves the value into the
capture request's `environment.platform`, which this adapter reads. The plan
variant itself uses flat fields; a nested `environment` object is invalid.
Accepted planned platforms are `web`, `ios`, and `android`. Omitting platform
preserves existing web dispatch and core digests. Adding or changing an effective
platform requires renewed UI mapping approval and capture.
Web variants retain their HTTP routes and browser capture. Native renders do
not require an app URL or viewport. Component captures remain Storybook based;
native recordings are not supported by these hooks.

The hook runs from `cwd` relative to the project invocation directory, receives
literal argv (no shell expansion), and must exit zero and write a PNG at
`$STELE_CAPTURE_OUTPUT/actual.png`. Every invocation gets a fresh directory,
removed after success or failure. Nonzero exit, timeout, missing image and
invalid PNG fail the capture. The platform hook is responsible for selecting
and locking its simulator/emulator, setting theme/locale/fixture, waiting for
the checkpoint, and capturing only the application surface at the reference's
scale. Stele compares the PNG with Paper using the existing screen tolerances,
and writes the usual expected, actual and diff media and digest provenance.

Inputs are `STELE_CAPTURE_ROUTE`, `STELE_CAPTURE_VARIANT`, and
`STELE_CAPTURE_ENVIRONMENT` (JSON with platform, target, device, viewport, theme,
locale and fixture when planned). Never interpolate these into shell code.

For existing XCUITest suites, a project hook should run `xcodebuild test` with
an explicit iOS simulator destination and a fresh `-resultBundlePath` under
`STELE_CAPTURE_OUTPUT`. At the requested checkpoint, attach
`XCTAttachment(screenshot: app.screenshot())`, name it `stele-<checkpoint>`, and
set `lifetime = .keepAlways`. Export the bundle's attachments with the installed
Xcode's `xcrun xcresulttool export attachments`, select the uniquely named
checkpoint attachment from its manifest, and copy it to `actual.png`. Refuse
missing or ambiguous attachments. Do not screenshot a simulator after the test
has torn down the app. This keeps state setup and screenshots in the same test.

For Android instrumentation, select the requested checkpoint in androidTest,
wait for UI idleness, then save `UiDevice.getInstance(instrumentation).takeScreenshot(file)`
to the test app's external files directory. A hook runs the selected connected
instrumentation test with Gradle and an explicit emulator serial, then uses
`adb -s "$serial" pull` to copy that checkpoint image to
`$STELE_CAPTURE_OUTPUT/actual.png`. Remove the device-side image before the
run so a successful test that skips the checkpoint cannot reuse it.

Maestro is another hook option for either native platform; it does not require
React Native. A project script can select an allowlisted flow from
`STELE_CAPTURE_ROUTE` and run:

```sh
maestro test -e "CAPTURE_PATH=$STELE_CAPTURE_OUTPUT/actual" "$flow"
```

The flow drives the app, waits for the checkpoint, and ends with:

```yaml
- takeScreenshot: ${CAPTURE_PATH}
```

Use a dedicated device and configure its state from the environment JSON.
`runner-maestro` continues to report behavioral test outcomes; it does not
produce this UI result manifest. Hooks should fail if setup or tests fail.

Core also requires project-owned `@presents ui.<name>.<id>` comments on native
surface declarations and `@captures ui.<name>.<id>` on capture test declarations,
using the approved scope's real identity. Put native source and test directories
in target paths and runner folders so core scans nested modules (including
`apps/android/app/src/androidTest`). Missing bindings produce
`UI_SURFACE_MISSING` / `UI_CAPTURE_PRODUCER_MISSING` even when screenshots exist.
Adding this adapter configuration does not resolve missing behavioral evidence
anchors or automatically verify a project's planned captures.

### Consumer example: nested XCUITest and androidTest layout

Assume this layout, running Stele from the repository root:

```text
apps/ios/App.xcodeproj
apps/ios/App/SignInView.swift
apps/ios/AppUITests/SignInCaptureTests.swift
apps/android/settings.gradle.kts
apps/android/gradlew
apps/android/app/build.gradle.kts
apps/android/app/src/main/java/com/example/app/SignInScreen.kt
apps/android/app/src/androidTest/java/com/example/app/SignInCaptureTest.kt
scripts/capture-ios.sh
scripts/capture-android.sh
ui/auth-screens.json
```

Merge these entries into `stele.config.json`, preserving existing web/server
runners and targets. Replace the simulator UDID, scheme and test target with
those from the app. The configured language executables must be installed.

```json
{
  "schemaVersion": 1,
  "languages": {
    "stele-swift": { "command": ["stele-swift"] },
    "stele-kotlin": { "command": ["stele-kotlin"] }
  },
  "targets": {
    "ios": { "paths": ["apps/ios/App/**", "apps/ios/AppUITests/**"] },
    "android": { "paths": ["apps/android/app/src/main/**", "apps/android/app/src/androidTest/**"] }
  },
  "runners": [
    {
      "runner": "xcodebuild",
      "match": ["apps/ios/AppUITests/**/*.swift"],
      "project": "apps/ios/App.xcodeproj",
      "scheme": "App",
      "target": "AppUITests",
      "destination": "platform=iOS Simulator,id=YOUR-SIMULATOR-UDID"
    },
    {
      "runner": "gradle",
      "match": ["apps/android/app/src/androidTest/**/*.kt"],
      "task": "connectedDebugAndroidTest"
    }
  ],
  "ui": { "adapter": { "command": ["stele-ui-paper"] } }
}
```

Runner folders are expressed by the literal prefixes of `match` globs; there
is no `folders` field. The Android Gradle root is discovered from
`apps/android/settings.gradle.kts`. Choose `connectedAndroidTest` instead if
that is the project's intended aggregate task. Add separate runner entries for
`apps/ios/AppTests/**/*.swift` and Android `src/test/**/*.kt` if those tests also
carry behavioral anchors. Include their directories in the respective targets.

Copy the following to `stele-ui-paper.json` (merge any existing relay settings):

```json
{
  "nativeCapture": {
    "ios": { "command": ["bash", "scripts/capture-ios.sh"], "cwd": ".", "timeoutMs": 300000 },
    "android": { "command": ["bash", "scripts/capture-android.sh"], "cwd": ".", "timeoutMs": 300000 }
  }
}
```

Implement those two project scripts using the native hook contract above.
The iOS script selects the XCUITest and exports its named xcresult attachment;
the Android script selects the instrumentation test, removes its old device
image, runs Gradle, and pulls its fresh PNG. Both must fail on a failed test or
missing checkpoint and write exactly `$STELE_CAPTURE_OUTPUT/actual.png`.
The `runners` entries execute behavioral evidence separately; they do not
invoke these capture hooks or pass the capture environment to tests. Each
hook must explicitly forward the requested variant/fixture to its test setup.

A copyable `ui/auth-screens.json` skeleton is:

```json
{
  "kind": "screens",
  "members": [
    {
      "key": "sign-in",
      "title": "Sign in",
      "route": "/sign-in",
      "paper": { "ios-light": "REPLACE_IOS_ARTBOARD", "android-light": "REPLACE_ANDROID_ARTBOARD" }
    }
  ]
}
```

Use real Paper node IDs. Point the existing UI plan's entrypoint `ref` at this
mapping. For a scope targeted at `ios`, plan an `ios-light` variant with
`{ "key": "ios-light", "platform": "ios", "theme": "light" }`; for its Android
scope use `android-light` with `platform: "android"`. Preserve the approved
scope IDs and design digests; mapping changes go through normal discovery and
maintainer review. Do not invent new IDs to silence missing-anchor errors.

Place anchors directly above compatible declarations, using each platform's
actual planned scope ID. The IDs below are examples to replace, not approved
scope identities. In `apps/ios/App/SignInView.swift`:

```swift
// @presents ui.iosauth.0123456789ab
struct SignInView: View {
    // Existing sign-in implementation.
}
```

Inside the existing `XCTestCase` subclass in
`apps/ios/AppUITests/SignInCaptureTests.swift`:

```swift
// @captures ui.iosauth.0123456789ab
func testSignInCapture() {
    let app = XCUIApplication()
    app.launch()
    // Apply the requested fixture and wait for the sign-in screen here.
    let image = XCTAttachment(screenshot: app.screenshot())
    image.name = "stele-sign-in"
    image.lifetime = .keepAlways
    add(image)
}
```

In `apps/android/app/src/main/java/com/example/app/SignInScreen.kt`, attach
`@presents` to the existing screen function (retain its Compose annotation):

```kotlin
// @presents ui.androidauth.abcdef012345
@Composable
fun SignInScreen() {
    // Existing sign-in implementation.
}
```

Inside the existing instrumentation test class in
`apps/android/app/src/androidTest/java/com/example/app/SignInCaptureTest.kt`:

```kotlin
// @captures ui.androidauth.abcdef012345
@Test
fun signInCapture() {
    // Launch the app, apply the requested fixture and wait for sign-in here.
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    val device = UiDevice.getInstance(instrumentation)
    device.waitForIdle()
    val directory = requireNotNull(instrumentation.targetContext.getExternalFilesDir(null))
    check(device.takeScreenshot(File(directory, "stele-sign-in.png")))
}
```

Use the project's existing XCTest/SwiftUI and JUnit/Compose/UIAutomator imports
and dependencies. A file-header comment, a comment in a YAML flow, or an
unattached comment does not mark the native declaration. `@verifies` anchors
for behavioral evidence remain separate and must name planned evidence IDs.

T1 owns core's nested-module discovery diagnostic and possible automatic
Gradle/Xcode discovery. Explicit runner globs and target paths above avoid
relying on that auto-discovery. T2 owns stele#177's instrumented Gradle execution
and coverage/docs for the configurable iOS Simulator destination; use a core
build containing that work for Android evidence execution. The iOS destination
field already exists; omitting it defaults to macOS. T3 supplies screenshot
hooks only. None of these changes installs consumer scripts or fixes anchors
in the consuming repository automatically.
