# Rebase/approval follow-up — 13 November 2026

- Rebased onto origin/main 3ef660d. Retained both native-capture regressions and planned-screen regressions when resolving the two appended-test conflicts.
- jensvs's supplied approval was recorded through the normal digest-bound Stele command: 1 unit and 1 integration evidence entry, approver jensvs, via agent-confirmed. Review/decision digests and the source authorisation are in approval-records.md.
- pnpm install --frozen-lockfile and the complete pnpm verify pass: 170 package/tooling tests, package typechecks, installed-pin check, and all 11 OpenSpec scopes. Planned-screens executes 3/3 linked tests with its evidence approved.
- Host commands are in HOST-VALIDATION.md. Use the declared pnpm 11.8 executable for subprocesses in temporary fixture projects too; a global Corepack pnpm 12 default changes .npmrc credential handling. No test was weakened. Initial ENOSPC failures cleared after host disk space recovered.
- Release order is adapters, private renderer, then core with a verified new-renderer pin. Current Stele rc.15 pin remains compatible; future hashes/revisions are not fabricated. See release-plan.md.

---

# Verification — 4 November 2026

- PASS: all six installed adapter package suites, 148/148 tests. Paper passes 44/44 including wholly undesigned discovery through pinned Stele; Figma passes 34/34 including the four formerly sandbox-blocked conformance tests. Tests use local provider fakes, not live Paper or Figma.
- PASS: package TypeScript checks (`tsc --noEmit -p .` for each installed package).
- PASS: `node tooling/install-stele.ts --check`: the installed artifact matches stele-spec 0.1.0-rc.15 / 7e3a5008f1f6.
- PASS: OpenSpec strict validation, verification identities and linkage; `stele check --change planned-screens` runs 3/3 anchored tests successfully. Its only remaining errors are the two human evidence approvals. No approvals were recorded.
- The pnpm workspace wrapper is unavailable; its installed-artifact check, package typechecks and package suites were run directly offline. Human plan approval remains with the maintainer.

## Compatibility

No contract shape changes or core code imports. The existing pinned inventory schema already supports absent designs. The Paper conformance regression proves this against the installed pinned artifact; pins remain unchanged. Scope-level locators and digests remain required even if no member has a frame.

## Initial attempt

On 2 November, the sandbox blocked four Figma conformance listeners. The 4 November rerun permits localhost test servers and resolves those failures without code changes.
