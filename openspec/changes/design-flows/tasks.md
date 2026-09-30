## 0. Pinned Stele

- [x] 0.1 Re-pin Stele 0.1.0-rc.15: pin its release, or the merge commit of jensvansteen/stele#81 or later with `"release": null` until rc.15 is published. Run `pnpm stele:install`. Verify:
  - `pnpm verify` passes, with the existing conformance tests unchanged;
  - the pinned `inventory.schema.json` has `designs`;
  - a scratch inventory with a variant listed as `[]` and no declaration shows as `missing-optional` in `stele ui show --phase plan --json`. It did not: rc.15 rejects empty kinds, so the plan was revised (design.md decisions 1 and 9).

## 1. Shared pieces

- [x] 1.1 Add the `designs` and thumbnail types to adapter-kit's UI contract, and `thumbnailPng`, a box reduction to a maximum width encoded as PNG. Verify with `pnpm typecheck` and a kit unit test of the reduction.
- [x] 1.2 Add `readingOrder(boxes)` and `alignFlow(variants)` to adapter-kit. Verify with `packages/adapter-kit/tests/flow.test.ts` (`scn.designflows.b8fb0c9cf3ff.unit`, `scn.designflows.232f3972d5bf.unit`) and a reading-order table test.
- [x] 1.3 Add the `thumbnails` configuration field to web-capture's shared parsing, refusing a non-positive width. Verify with `packages/web-capture/tests/config.test.ts`.

## 2. Flows

- [x] 2.1 ui-figma: parse flow mappings and Figma sources (section, page, prototype with `via`), refusing mismatched scope kinds and unplanned variants. Verify with `scn.designflows.4999dadf2893.unit`.
- [x] 2.2 ui-figma: select frames from sections and pages in reading order, and follow prototypes. Verify with `scn.designflows.28f7ba101b5b.unit`, `scn.designflows.69844502340a.unit`, and `scn.designflows.7fd006b7cbd1.unit`.
- [x] 2.3 ui-figma: discover flow inventories with keys, orders, per-variant kinds, and the recording on the last checkpoint. Capture checkpoint renders, and report errors for unmapped checkpoints. Verify with `scn.designflows.e6bbb902cdea.unit`, `scn.designflows.17e0873cfff0.unit`, and `scn.designflows.99d23eb8b34e.unit`.
- [x] 2.4 web-capture: implement `Renderer.journey` with `recordVideo`, and the recording capture: its media, duration, recording limit, and the error for a step that fails. Verify with `packages/web-capture/tests/journey.test.ts`: `scn.designflows.f7bd8635ea92.unit`, and `scn.designflows.99d23eb8b34e.integration` with real Chromium. Resolve design.md open question 1 first, because the answer decides whether CI installs Chromium for `pnpm test`.
- [x] 2.5 ui-paper: parse flow mappings with page sources, refusing prototypes. Read page artboards through `get_children` and `get_node_info` in reading order, then discover and capture as in 2.3. Verify with `scn.designflows.4999dadf2893.unit.2`, `scn.designflows.30bcc8ceb1be.unit`, and `scn.designflows.17e0873cfff0.unit.2`. Extend the fake relay to serve pages.
- [x] 2.6 ui-paper: add `flows` to the design digest and to `stele-ui-paper digest`, without changing the digests of screen and component mappings. Verify with `scn.designflows.6b16d77e473f.unit` and the existing digest tests unchanged.

## 3. Design coverage data

- [x] 3.1 Both adapters: list every planned variant on every member, and declare present, `notApplicable`, and missing designs. Add screens' `notApplicable` and components' per-variant nodes. Verify with `scn.designcoveragedata.c836dd37079b.unit` and `scn.designcoveragedata.c836dd37079b.unit.2`.
- [x] 3.2 Both adapters: implement opt-in thumbnails. Figma uses the image API at a reduced scale, cached by version. Paper uses a scale-1 screenshot and the box reduction. A failure is logged and never fails discovery. Verify with `scn.designcoveragedata.f945efbc05c2.unit` and `scn.designcoveragedata.f945efbc05c2.unit.2`.

## 4. Storybook inventory

- [x] 4.1 web-capture: implement the `index.json` reader (versions 4 and 5, `url` or `dir`), the include and exclude globs, the parameters readers (preview `extract()`, file, none), and the override merge. Verify with `packages/web-capture/tests/storybook.test.ts` and a fixture `index.json`: `scn.storybookinventory.54ba0a7e87cb.unit`, `scn.storybookinventory.0d502f24ba7b.unit`, and `scn.storybookinventory.918cac3fec6c.unit`.
- [x] 4.2 ui-figma: implement the storybook mapping with Figma link rules, and exit 3 for an unavailable Storybook. Verify with `scn.storybookinventory.c3d1ed841aef.unit`, `scn.storybookinventory.00dc4d18783b.unit`, and `scn.storybookinventory.c7c0c0857d69.unit`.
- [x] 4.3 ui-paper: implement the storybook mapping with Paper's link rule. Verify with `scn.storybookinventory.bad67674fd97.unit`.
- [x] 4.4 Add the member-source seam that decision 12 describes, with the hand mapping and Storybook as its only implementations. Verify that `pnpm typecheck` and all adapter tests pass unchanged.

## 5. Conformance against the pinned Stele

- [x] 5.1 ui-figma conformance: flow inventories and results against the schemas; `stele ui discover` and `ui show` of a flow, a screen coverage matrix, and a storybook component set with the fake Figma API. Verify with `scn.designflows.5d2598192344.unit`, `scn.designflows.e299bce02f54.integration`, `scn.designcoveragedata.a9811e7a12c2.integration`, and `scn.storybookinventory.5ca7b8bccbc2.integration`.
- [x] 5.2 ui-paper conformance: the same for flows and coverage with the fake relay. Verify with `scn.designflows.5d2598192344.unit.2`, `scn.designflows.e299bce02f54.integration.2`, and `scn.designcoveragedata.a9811e7a12c2.integration.2`.

## 6. Documentation and self-verification

- [x] 6.1 Update the READMEs of ui-figma, ui-paper, and web-capture. Cover:
  - flow mappings and the ordering rules;
  - prototypes and `via`;
  - recordings;
  - `designs` and why approvals go stale once;
  - thumbnails;
  - storybook mappings and parameters;
  - the Code Connect follow-up.

  Verify that `pnpm verify` passes.
- [x] 6.2 Anchor every requirement and planned evidence entry, then run `pnpm stele check --change design-flows`. Verify that it reports nothing but the maintainer's pending approvals.
