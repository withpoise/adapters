<!-- stele: spec v1 -->
## ADDED Requirements

### Requirement: Install exactly the pinned Stele
Verification-ID: req.adapterkit.8ae040974f9a

`stele-artifact.json` SHALL pin the package, exact version, repository, full source commit, and optionally the release tag, asset, and SHA-256 of the Stele whose contracts the adapters implement. The installer SHALL install exactly that artifact into `.stele/`: from a checkout at the pinned commit without tracked changes, a fresh clone of it, a tarball, or the pinned release with a matching SHA-256; `--check` SHALL fail when the installed Stele differs; and Git SHALL run without inherited `GIT_` variables.

#### Scenario: Refuse a Stele that is not the pinned one
Verification-ID: scn.adapterkit.b3243f6342ca

- **WHEN** the installer is given a checkout at another commit or with tracked changes, a release asset with another digest, or checks an installed Stele of another version or commit
- **THEN** it refuses and names what differs

### Requirement: Read what Stele passes a runner
Verification-ID: req.adapterkit.9b47be8f09d1

The kit SHALL read the arguments Stele appends to a Playwright-shaped runner command, the file pattern, an optional title pattern, and the JSON reporter, and SHALL refuse any other option and anything but one file pattern. It SHALL read `STELE_TEST_NAMES`, match the file pattern against a path or its resolved path, and derive run IDs and a retention policy from the environment.

#### Scenario: Read the invocation Stele recorded
Verification-ID: scn.adapterkit.6d0028cfd3b1

- **WHEN** the kit reads the arguments of Stele's canonical runner invocation with a project root
- **THEN** the file pattern matches exactly the fixture's journey file and the title pattern matches its tests

#### Scenario: Refuse an option it would not forward
Verification-ID: scn.adapterkit.e00222e983cf

- **WHEN** the arguments carry `--workers 2`, another reporter, or two file patterns
- **THEN** reading them fails and names the problem

### Requirement: Read and write Playwright-shaped reports
Verification-ID: req.adapterkit.13228bc05116

The kit SHALL read the tests of a Playwright JSON report with their title paths, projects, statuses, and attachments as Stele reads them, and SHALL write a Playwright-shaped report of another runner's outcomes: one file suite per test file, one spec per test, one project, attachments on the result, and setup errors as report errors.

#### Scenario: Read Stele's canonical report as Stele does
Verification-ID: scn.adapterkit.f5b9c2fb3af5

- **WHEN** the kit reads the canonical Playwright report of Stele's runner fixture
- **THEN** every selector's statuses agree with the outcomes Stele stored: passed, failed, skipped, and not run

#### Scenario: Write a report that reads back
Verification-ID: scn.adapterkit.892dc8e0dbc2

- **WHEN** the kit writes a Playwright-shaped report of a passed test with a video and a failed test
- **THEN** reading it back gives both tests with their statuses and attachments

### Requirement: Speak the UI adapter contract
Verification-ID: req.adapterkit.78ec2e04e8b0

The kit SHALL find the request Stele passes, read it and refuse an unsupported version or operation or a request that lacks the outputs its operation needs, and SHALL write media references relative to the project root with their digest, type, size, and PNG dimensions, so that inventories and results it produces validate against Stele's JSON Schemas.

#### Scenario: Read Stele's recorded requests and write valid outputs
Verification-ID: scn.adapterkit.0c56c52ed4cc

- **WHEN** the kit reads Stele's recorded discovery and capture requests and writes an inventory and a result for them
- **THEN** the requests, the inventory, and the result validate against Stele's schemas

#### Scenario: Refuse a request it cannot answer
Verification-ID: scn.adapterkit.1b93617ca5ae

- **WHEN** a request has schema version 2, an unknown operation, a discovery scope without an inventory path, or a capture without an output folder
- **THEN** reading it fails and names the problem

### Requirement: Judge a capture
Verification-ID: req.adapterkit.2f9ae6994c24

The kit SHALL compare two PNG images flattened on white and laid top-left on a common canvas with a per-pixel threshold of 0.05, measure the mismatch over the content area, report a size off by more than 10 % and 4 px, and measure unmatched edges with a slack of 3 px, and SHALL judge a capture matched only within the given tolerances, as the pilot project settled.

#### Scenario: Judge identical, recoloured, resized, and moved renders
Verification-ID: scn.adapterkit.4b462baa61cc

- **WHEN** a render is compared with itself, with a recoloured copy, with a smaller copy, and a screen with a copy whose layout moved
- **THEN** the first matches and the others are mismatched, and the diff marks the differing pixels

### Requirement: Hold a machine resource for one batch
Verification-ID: req.adapterkit.6e5f2a0f78ba

The kit SHALL lock a machine resource, such as a simulator, for one holder across processes, SHALL take over a lock whose owner no longer runs, and SHALL refuse a live one or one being taken, naming its holder.

#### Scenario: Refuse a resource another batch holds
Verification-ID: scn.adapterkit.9022de6a97c6

- **WHEN** a second holder asks for a lock a live process holds
- **THEN** it is refused with the first holder's name, and after the release it is granted
