<!-- stele: spec v1 -->
## Purpose

Keeps the Paper adapter working as Paper's MCP tool surface changes: how it lists Paper's files, which older Paper versions it still serves, and how it stays limited to read tools.

## ADDED Requirements

### Requirement: List Paper's files with the tool Paper offers
Verification-ID: req.papermcptools.ffb0eab92941

The adapter SHALL learn which files Paper has, and which of them are open, by calling `list_resources` and reading the entries of type `file` in its `resources`. A folder SHALL never be taken for a file. When the relay answers that `list_resources` is an unknown tool, the adapter SHALL call `list_files` of earlier Paper versions instead, reading its `files`. When Paper knows neither tool, the run SHALL fail and name both. The adapter SHALL call `open_file` only for a file that the listing does not show as open.

#### Scenario: Open a file only when the listing shows it closed
Verification-ID: scn.papermcptools.58711e2681ca

- **WHEN** Paper lists the scope's file as open, closed, or only as a folder of that ID, and discovery runs
- **THEN** `open_file` is sent once for the closed file and not at all for the open one, and the folder is not taken for the file

#### Scenario: Serve a Paper that only has list_files
Verification-ID: scn.papermcptools.d7d223b26f30

- **WHEN** the relay answers that `list_resources` is an unknown tool and lists files with `list_files`
- **THEN** discovery and capture succeed, and the relay was asked `list_resources` once and `list_files` once

#### Scenario: Name both listing tools when Paper knows neither
Verification-ID: scn.papermcptools.78770257007a

- **WHEN** the relay answers that both `list_resources` and `list_files` are unknown tools
- **THEN** the run fails with a message naming both tools, and it is not reported as an unavailable Paper

#### Scenario: Discover through Stele on the current and the older Paper
Verification-ID: scn.papermcptools.d455ea4c26d9

- **WHEN** the pinned Stele runs `stele ui discover` on a project with a Paper component set and this adapter, once with a fake relay that serves `list_resources` and once with one that serves only `list_files`
- **THEN** both discoveries are current

### Requirement: Keep the allowlist to tools Paper marks read-only
Verification-ID: req.papermcptools.e0243c71e506

The adapter SHALL send only tools that appear in its allowlist, and every allowlisted tool that Paper's tool list names SHALL be annotated read-only there. The allowlist SHALL not include a tool that writes to a design or to the user's disk, even when Paper annotates it read-only.

#### Scenario: Check the allowlist against Paper's recorded tool list
Verification-ID: scn.papermcptools.724394651b6a

- **WHEN** the allowlist is compared with a recorded `tools/list` answer of Paper Desktop
- **THEN** each allowlisted tool except the retired `list_files` is in that list and annotated read-only, and `export` and `export_combined_pdf` are not allowlisted
