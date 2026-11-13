# Planned-screens release sequence

Order: **adapters → private review UI archive → core repinned to that renderer**. The complete maintainer-only commands, proposed unused versions (adapters 0.1.3, renderer 0.1.0-rc.16, core 0.1.0-rc.35), archive validation and repin procedure are in [core's release handoff](https://github.com/stele-build/stele/blob/feat/planned-screens/openspec/changes/planned-screens/release-plan.md).

This repository keeps its existing Stele 0.1.0-rc.15 artifact pin. Planned members and error display require no new contract field. Updating an immutable release pin before the new release bytes and merge revision exist would invent provenance. No canonical fixtures are changed.

The adapter release can enable planned-screen discovery immediately on existing cores. Release the renderer before the new core so core's required `internal/stele/review-ui.pin.json` repin can embed the actual renderer containing this change. The invalid-field diagnostic requires the core update; clients only present it.

Before a private renderer release, prepare matching package/lockfile/releaseVersion metadata, update the release tool's legacy repository string to stele-build/stele-ui, verify an annotated tag and clean final main revision, and publish only the verified private archive through the maintainer procedure. Never npm-publish @stele/review-ui. The adapter tag workflow alone publishes its scoped packages to GitHub Packages. No release, tag, merge or publication is performed as part of these feature branches.

After core is released, an optional consumer artifact update must use the actual spec and platform archive SHA-256 values, normal installer and fixture synchroniser, followed by the full gate. This is not a prerequisite for the present schema-compatible feature.

## Core candidate coordination

The existing local Stele PM handoff `agp-nested-junit-rc34.md` targets the AGP fix at core rc.34. Keep that hotfix candidate available; the coordinated planned-screens core release is proposed for rc.35 (or the next unused candidate jensvs selects). No version is reserved, tagged or published here. Do not delay the independent AGP hotfix for the private renderer release.
