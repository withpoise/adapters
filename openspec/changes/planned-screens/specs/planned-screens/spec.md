<!-- stele: spec v1 -->
## ADDED Requirements

### Requirement: Discover planned screens
Verification-ID: req.plannedscreens.4716162b9487

Paper and Figma screen mappings SHALL accept an empty design object and report the member with every planned variant and no design declaration. Nonempty invalid design references SHALL remain invalid.

#### Scenario: Discover empty design references
Verification-ID: scn.plannedscreens.3b0a79544564

- **WHEN** a screen is planned with an empty design reference
- **THEN** it remains visible as missing in each applicable variant according to scope policy
