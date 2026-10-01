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
