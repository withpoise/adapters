<!-- stele: spec v1 -->
## ADDED Requirements

### Requirement: Read measured nodes through current Paper tools
Verification-ID: req.papermcptools.20469fe09455

The adapter SHALL request node information with `fileId` and `nodeIds`, read the requested node from `nodes`, and request its JSX with only `fileId`, `nodeId` and `styles: "inline"`.

#### Scenario: Preserve the digest of unchanged inline JSX
Verification-ID: scn.papermcptools.0b1f3c0de9bf

- **WHEN** a strict Paper relay serves the same measured node, styles and inline JSX as in 0.1.2
- **THEN** the relay accepts the node and JSX requests and the node digest matches 0.1.2
