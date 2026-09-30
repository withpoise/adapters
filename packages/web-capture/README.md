# @stele/web-capture

The implementation side of Stele's web UI adapters, shared by [`@stele/ui-figma`](../ui-figma) and [`@stele/ui-paper`](../ui-paper): a component rendered by its Storybook story, or a screen of the running app at a variant's viewport, signed in as a user, judged against the design provider's image with [`@stele/adapter-kit`](../adapter-kit)'s judgement.

- `Renderer` drives Chromium with Playwright, loaded on the first capture (`playwright` is an optional peer dependency).
- `parseWebCaptureConfig` reads the fields every web adapter's configuration shares: `storybookUrl`, `appUrl` (overridden by `STELE_UI_STORYBOOK_URL` and `STELE_UI_APP_URL`), `signIn`, `hide`, `busy`, and `tolerances`. An adapter adds its provider's fields.
- `unreachableService` names Storybook or the app when a capture needs one that does not answer; the adapter then exits with 3.
- `renderImplementation` renders a member's story or screen, and `judgeCapture` judges it against the design image and writes the expected, actual, and diff images.

The judgement and its tolerances are documented in [`@stele/ui-figma`](../ui-figma#judgement).
