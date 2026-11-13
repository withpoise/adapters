# Host validation — planned-screens

Run from this adapters worktree in a normal interactive zsh.

```sh
export MISE_GO_VERSION=1.24.13 MISE_GOLANGCI_LINT_VERSION=2.13.2
mkdir -p .stele/host-bin
ln -sf /Users/m1/.cache/node/corepack/v1/pnpm/11.8.0/bin/pnpm.cjs .stele/host-bin/pnpm
export PATH="$PWD/.stele/host-bin:/Users/m1/.local/share/mise/installs/node/24.22.1/bin:$PATH"
pnpm install --frozen-lockfile
pnpm verify
git add HOST-VALIDATION.md openspec/changes/planned-screens
git commit -m "docs(ui): record planned-screen approval and release sequence"
git push origin HEAD:refs/heads/feat/planned-screens
```

Keep all hooks enabled; pre-push runs pnpm verify again. The planned-screens approval is authorised by jensvs on 13 November 2026. Approvals for unrelated active changes are not included. Do not use --no-verify, force push, create PRs, merge, tag or publish. See release-plan.md for maintainer-only release steps.

The pinned pnpm 11.8 executable must also serve subprocesses in temporary fixture projects. A global Corepack pnpm 12 default changes .npmrc credential handling and is not this repository’s declared toolchain. The .stele/host-bin symlink is local/ignored and does not bypass a hook or alter a test.
