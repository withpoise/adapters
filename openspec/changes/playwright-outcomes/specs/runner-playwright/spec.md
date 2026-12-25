<!-- stele: spec v1 -->
## ADDED Requirements

### Requirement: Forward a companion reporter
Verification-ID: req.runnerplaywright.4741e6a092e4

The Playwright runner SHALL accept a final combined reporter argument with JSON followed by one absolute module path, preserve the normal JSON output and refuse relative paths or multiple companions.

#### Scenario: Report outcomes alongside JSON
Verification-ID: scn.runnerplaywright.eae87b5364f9

- **WHEN** a caller supplies a single absolute companion reporter after JSON
- **THEN** Playwright receives both reporters with the original selection and output location, and malformed combinations are refused
