## 1. Shared implementation side

- [x] 1.1 Move `render.ts` and the service, sign-in, hide, busy, and tolerance parsing from `@stele/ui-figma` into a new `packages/web-capture` (`@stele/web-capture`, optional `playwright` peer), have ui-figma import it, and verify ui-figma's tests pass unchanged and `pnpm typecheck` passes.

## 2. Paper endpoint

- [x] 2.1 Add `packages/ui-paper` (package.json, tsconfigs, bin `stele-ui-paper`) mirroring ui-figma, and verify `pnpm install` and `pnpm typecheck` pass.
- [x] 2.2 Implement the endpoint interface and `StdioRelayEndpoint`: relay resolution (`STELE_UI_PAPER_RELAY`, `paper.relay`, the app bundle, `~/.paper/bin/paper`), handshake, deadlines, and the header and file checks. Verify it with `tests/paper.test.ts` against `tests/fake-paper-relay.ts` (`scn.uipaper.065c5b0bdb25.unit`).
- [x] 2.3 Enforce the read-tool allowlist and `open_file` only for a file that is not open, and verify the fake relay's log and the refusal (`scn.uipaper.f0295eaa623b.unit`).

## 3. Digest, discovery, capture

- [x] 3.1 Implement the Paper locator, node, member, and design digests, and the `digest` command, and verify `tests/digest.test.ts` (`scn.uipaper.b0a5f85f95cf.unit`).
- [x] 3.2 Implement mappings with `paper` nodes, `stele-ui-paper.json` (refusing `url`), and discovery, and verify the member, variant, and revision output (`scn.uipaper.fb6cc6a13893.unit`, `scn.uipaper.0257bba2d31f.unit`).
- [x] 3.3 Implement capture: the design check, the JPEG decode, the box filter, and the type and size checks on `get_screenshot`, and the kit's judgement. Verify `scn.uipaper.56f2e8e48746.unit`, `scn.uipaper.5f43791146ad.unit`, and `scn.uipaper.7f79a718537b.unit`.
- [x] 3.4 Implement `runRequest`, `status`, and `audit` with exit 3 for an unavailable relay, Desktop, Storybook, or app, and verify `scn.uipaper.b29fe12cfdf9.unit`.

## 4. Conformance and live verification

- [x] 4.1 Validate inventories and results against the pinned Stele's schemas, and run its `stele ui discover` with `STELE_UI_PAPER_RELAY` pointing at the fake relay. Verify with `tests/conformance.test.ts` (`scn.uipaper.818c10df2d83.unit`, `scn.uipaper.1b370c81baa6.integration`).
- [x] 4.2 Write the on-demand live check `tests/live.ts`, with no Stele anchor and outside `pnpm test`, run by `pnpm --filter @stele/ui-paper test:live`. It runs against `STELE_UI_PAPER_LIVE_FILE`, discovers twice, and runs a preview capture against a served page of the artboard's size and background. It skips with its reason when the variable is unset or Paper is unavailable. Verify that it skips without the variable and that `pnpm test` does not run it.
- [x] 4.3 Add `.github/workflows/paper-live.yml`, triggered by `workflow_dispatch` only, on `[self-hosted, stele-mac]`. It runs `tooling/start-paper.sh`, which stops at once on Paper's MCP limit, leaves a notice on 3, then runs `test:live` with `STELE_UI_PAPER_LIVE_REQUIRED=1`. Revert the live wiring in `self-verify`. Verify with actionlint, and with `gh workflow run paper-live.yml` once the quota allows.

## 5. Documentation and self-verification

- [ ] 5.1 Write `packages/ui-paper/README.md` and `packages/web-capture/README.md` covering scopes, locators, the digest, mappings, configuration, the relay, unavailability, the audit, and the live check's variables. Verify `pnpm verify` passes.
- [ ] 5.2 Anchor every requirement and planned evidence entry, then run `pnpm stele check --change ui-paper` and verify it reports nothing but the maintainer's pending approval.
