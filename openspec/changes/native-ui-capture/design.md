# Design

Use native test hooks rather than extending the iOS/React Native build lifecycle in runner-maestro. A platform configuration supplies argv, cwd and timeout. Each invocation receives a unique empty output directory, route/checkpoint, variant and complete environment JSON. The command runs XCUITest with attachment export, Android instrumentation with adb pull, or Maestro. It must write actual.png and exit successfully. Never reuse preexisting screenshots. Commands are argv, never shell interpolated. Always remove temporary output, including failures. Native platforms bypass HTTP checks and viewport requirements; web and components retain their existing behavior. Unsupported native configuration fails explicitly. Shared judgeCapture produces expected/actual/diff with unchanged digest provenance.

Core inspection: internal/stele/ui_anchors.go emits the named diagnostics only when approved selected scopes lack anchors; anchors.go scans conventional roots (more than src/tests), target roots, runner folders and shallow Xcode projects. Producer installation does not create project anchors. This change does not claim to fix the 33 missing behavioral anchors or validate the private project's 74 captures.

## Consumer setup needed in Colochousing

Owned by the Coloc side; no T3 edits under `~/Projects/coloc`. The nested-layout
example in `packages/web-capture/README.md` supplies configuration and anchor
placement templates. Colochousing must:

1. Install/use the adapter build containing this change and keep its Paper relay, reference artboards and existing scope identities configured.
2. Add `nativeCapture.ios` and `nativeCapture.android` argv/cwd/timeout settings to its Paper adapter configuration, pointing to project-owned scripts.
3. Implement the iOS script: choose and lock the Simulator; forward checkpoint/variant/environment into XCUITest setup; run the selected test with an explicit Simulator destination and a fresh xcresult bundle; export the uniquely named retained screenshot attachment to `$STELE_CAPTURE_OUTPUT/actual.png`. Fail on test failure, missing or ambiguous attachment.
4. Implement the Android script: choose and lock the emulator/device; forward checkpoint/variant/environment into instrumentation setup; delete any old device screenshot; run the intended connected/managed-device Gradle task; pull the fresh checkpoint PNG to `$STELE_CAPTURE_OUTPUT/actual.png`. Fail on test failure or missing screenshot.
5. Add screenshot code at each requested checkpoint in XCUITest/androidTest, with deterministic sign-in fixtures, theme, locale, device sizing and readiness waits. Cover all planned native members/variants, not just the example sign-in checkpoint. Never capture after app teardown or reuse a previous image.
6. Configure `stele-swift`/`stele-kotlin` language adapters; add explicit runner `match` globs for nested XCUITest/XCTest and Android androidTest/unit-test directories; add those test folders and native implementation folders to the appropriate target `paths`. Preserve unrelated web/server entries. Runner folders come from `match`, not a `folders` property.
7. Bind each real UI scope's `@presents` to the native surface declaration and `@captures` to the corresponding capture test method, within that scope's target paths. Retain separate planned `@verifies` anchors for behavioral evidence; these UI anchors do not resolve the 33 missing evidence links by themselves.
8. Map native checkpoints with slash-prefixed routes (for example `/sign-in`) to the existing Paper artboards; use Stele rc.33 or later and set native variant `platform` to `ios` or `android` (or inherit it from scope `defaults`); core resolves this into adapter request `environment.platform` and provide the intended device/theme/locale/fixture. Update/discover mappings and obtain required maintainer approvals before counted verification.
9. Use the core containing T2 (thread `01a1a66f-28ac-7e31-b4ef-255765cd095e`) for stele#177 Android instrumentation support and the documented iOS Simulator destination setup. T1 (`01a1a66f-28ac-7d60-8d67-a3c0d6bee61e`) owns discovery diagnostics and possible nested-module auto-discovery; explicit globs/paths avoid depending on automatic discovery.
10. Run both project hooks on SDK-equipped hosts, then Stele UI discovery/capture and full verification. Review actual/reference/diff media for all planned captures; this adapter's subprocess tests do not establish that Colochousing's 74 captures pass.

The two T3 evidence-plan approvals remain for jensvs. They are unrelated to
consumer setup and have not been recorded by the agent.

## Core plan platform follow-up

Stele change `ui-capture-platform` adds optional flat platform fields to defaults and variants in rc.33. The adapter already dispatches on the resolved capture environment; only its consumer documentation needs correction. Variant platform overrides defaults. The adapter runtime contract and this change's behavioral requirements and approved evidence levels remain unchanged.

## Result environment follow-up

Paper and Figma capture result entries must retain an explicitly requested platform (ios/android/web), including error results, instead of overwriting it with chromium. Omitted platform retains the legacy chromium fallback. Core rc.33 validates explicitly planned platforms. This repairs the existing native screenshot requirement's result provenance; its scenarios and approved evidence entries are unchanged. Provider-level regression tests use real native subprocesses to verify dispatch, request environment and reported platform together.

## Selected-capture preflight

Paper and Figma must derive browser service requirements from selected captures' resolved environments, not unselected variants of their scopes. A mixed web/native scope can therefore capture only its native variants without a running HTTP app. Component selections still require Storybook; a selected web capture still requires the app. Requests with omitted or empty capture lists retain the prior scope-variant fallback. This repairs the existing native screenshot scenario's no-HTTP requirement; its specification and approved evidence levels remain unchanged.
