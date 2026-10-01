<!-- stele: spec v1 -->
## Purpose

How the adapter packages are named, bound to the private GitHub Packages registry, released from a version tag, installed by a consumer, and how the workspace names the core package it pins.

## ADDED Requirements

### Requirement: Name and bind every public package to GitHub Packages
Verification-ID: req.packagedistribution.f8d91f9112d0

Every package of the workspace that is not private SHALL be named `@jensvansteen/stele-<directory>` after its directory under `packages/`, SHALL publish to `https://npm.pkg.github.com` and no other registry, and SHALL name `jensvansteen/stele-adapters` and its directory as its repository. Workspace dependencies between packages SHALL use these names, and no package manifest, source, or test SHALL refer to the former `@stele/` scope. Command names SHALL stay as they were.

#### Scenario: Every public package is scoped and bound to GitHub Packages
Verification-ID: scn.packagedistribution.3070067b8f45

- **WHEN** the workspace's package manifests, sources, and tests are read
- **THEN** every public package has its scoped name, GitHub Packages as its publish registry, and this repository with its directory; every workspace dependency uses a scoped name; nothing refers to an `@stele/` package; and each command keeps its former name

#### Scenario: A packed package is ready to install
Verification-ID: scn.packagedistribution.5364d10b93e4

- **WHEN** each public package is packed
- **THEN** the tarball's manifest has the scoped name, the package's version, its workspace dependencies at that version under their scoped names, and its unchanged command names, and the tarball contains every file its exports and commands point to

### Requirement: Release every public package from a version tag
Verification-ID: req.packagedistribution.af0880a1ca57

A tag `v<version>` pushed on a commit of `main` SHALL run the repository's full checks and then publish every public package at that version to GitHub Packages, authenticated with the workflow's own token, which is granted `packages: write`. A version with a prerelease part SHALL publish under the dist-tag `next`, any other under `latest`. The release SHALL refuse a tag that is not a version, a tag whose version any public package does not carry, and a tagged commit that is not on `main`, before publishing anything. Nothing SHALL be published to any other registry.

#### Scenario: Choose the dist-tag from the version tag
Verification-ID: scn.packagedistribution.701509148cfa

- **WHEN** the release reads the tag `v0.2.0-rc.1`, and then the tag `v0.2.0`, with every public package at that version
- **THEN** it publishes under `next` for the first and `latest` for the second

#### Scenario: Refuse a tag the packages do not carry
Verification-ID: scn.packagedistribution.cd6637d813c1

- **WHEN** the release reads a tag that is not `v` and an exact version, or a version tag while a public package carries another version
- **THEN** it refuses before publishing and names the tag or each package whose version differs

#### Scenario: Publish only to GitHub Packages with the workflow's token
Verification-ID: scn.packagedistribution.ab98daa78f87

- **WHEN** the release workflow is read
- **THEN** it runs only for `v*` tags, refuses a commit not on `main`, runs the full checks before publishing, grants its token `packages: write`, publishes with that token to GitHub Packages, and names no other registry

### Requirement: Document how a consumer installs the packages
Verification-ID: req.packagedistribution.6cc1a2f1dd73

The repository SHALL document the consumer setup: an `.npmrc` that maps `@jensvansteen` to `https://npm.pkg.github.com` and reads the token from `NODE_AUTH_TOKEN`, a classic personal access token with `read:packages` on a developer's machine, and `GITHUB_TOKEN` with `packages: read` in CI. The documented `.npmrc` SHALL never hold a literal token.

#### Scenario: The documented `.npmrc` resolves the scope to GitHub Packages
Verification-ID: scn.packagedistribution.e238eca0ddd2

- **WHEN** a package manager reads the `.npmrc` the README documents, with `NODE_AUTH_TOKEN` set
- **THEN** `@jensvansteen` resolves to `https://npm.pkg.github.com`, the registry's token comes from `NODE_AUTH_TOKEN`, and the README names a classic personal access token with `read:packages` and `GITHUB_TOKEN` with `packages: read`

### Requirement: Pin core under its current or renamed package
Verification-ID: req.packagedistribution.4b2a15719c6c

`stele-artifact.json` SHALL accept core's package as `stele-spec` or `@jensvansteen/stele-spec` and refuse any other. The installer SHALL check the installed core under the name the pin gives, and the conformance tests SHALL read core's fixtures from where that package is installed.

#### Scenario: Pin core's renamed package
Verification-ID: scn.packagedistribution.898b44331206

- **WHEN** the pin names `@jensvansteen/stele-spec`, `stele-spec`, or another package
- **THEN** the first two are read with that name, the installed version is looked up and reported under that name, and the third is refused with a message that names both accepted names
