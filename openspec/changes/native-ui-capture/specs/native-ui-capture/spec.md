<!-- stele: spec v1 -->
## ADDED Requirements

### Requirement: Produce native screenshots
Verification-ID: req.nativecapture.50298ab983a1

Native iOS and Android render captures SHALL run a configured argv command with the requested environment and isolated output directory, require a fresh PNG, and reuse existing design comparison and result provenance. Failed commands and missing images SHALL fail the capture and temporary files SHALL be removed.

#### Scenario: Capture native screen
Verification-ID: scn.nativecapture.3d38a6d16e83

- **WHEN** a native platform command writes actual.png successfully
- **THEN** that image is compared with the provider reference without requiring an HTTP app or browser viewport

#### Scenario: Reject failed producer
Verification-ID: scn.nativecapture.88eaa10e535c

- **WHEN** a command fails or does not write a PNG
- **THEN** the capture fails without reusing old screenshots
