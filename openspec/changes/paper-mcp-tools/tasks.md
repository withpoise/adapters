## 1. Listing files

- [x] 1.1 Call `list_resources` in `PaperClient.files()`, keep only `file` entries, fall back to `list_files` on an unknown-tool answer, and name both tools when neither exists. Verify `scn.papermcptools.58711e2681ca.unit`, `scn.papermcptools.d7d223b26f30.unit`, and `scn.papermcptools.78770257007a.unit`.
- [x] 1.2 Add `list_resources` to the allowlist and keep `list_files` as the retired entry, with the reason beside it. Verify `scn.papermcptools.724394651b6a.unit`.

## 2. Fixtures and fake relay

- [x] 2.1 Record Paper's tool list and the listing shapes under `packages/ui-paper/tests/fixtures/` with invented content, and teach the fake relay the current, older, and neither modes.
- [x] 2.2 Run `stele ui discover` against the current and the older fake relay. Verify `scn.papermcptools.d455ea4c26d9.integration`.

## 3. Documentation and verification

- [x] 3.1 Update `packages/ui-paper/README.md` and the two `list_files` sentences in `openspec/changes/ui-paper/design.md`.
- [x] 3.2 Anchor every requirement and planned evidence entry, run `pnpm verify`, and run `pnpm stele check --change paper-mcp-tools`, which should report only the maintainer's pending approval.
