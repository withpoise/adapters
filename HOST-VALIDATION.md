# Journey outcomes · 22 December 2026

Run from the root of this worktree using Node 24.

```zsh
export MISE_GO_VERSION=1.24.13 MISE_GOLANGCI_LINT_VERSION=2.13.2
pnpm install --frozen-lockfile
pnpm stele:install --release
pnpm build
pnpm verify
git diff --cached --check
git diff --cached --stat
# After authorization only
git commit -m "feat(playwright): forward an optional outcome reporter"
```

# Hosted CI migration · 2026-12-20

Draft for review only. Review changed verification requirements with Jens before committing. Do not bypass hooks or publish. Validate the hosted jobs on private branches before disconnecting the five runner services. A workflow change alone cannot revoke runner access.

```zsh
cd "$(git rev-parse --show-toplevel)"
export MISE_GO_VERSION=1.24.13 MISE_GOLANGCI_LINT_VERSION=2.13.2
pnpm install --frozen-lockfile
pnpm verify
git diff --cached --check
git diff --cached --stat
# After authorization only
git commit -m "chore: prepare hosted CI and sanitize public examples"
```
