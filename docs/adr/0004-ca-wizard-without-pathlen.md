# 0004 — CA wizard without path length and name constraints fields

- Status: accepted
- Date: 2026-11-28
- Affects: FR-CA-1

## Context

FR-CA-1 lists optional pathLen / name constraints "if supported by the installed cert-manager
version". The cert-manager `Certificate` API has no field for the basic constraints path length.
`spec.nameConstraints` exists, but only behind the `NameConstraints` feature gate, which the app
cannot detect reliably from the API.

## Decision

The wizard form does not offer path length or name constraints. Users who need name constraints
add `spec.nameConstraints` in the Review step, where the generated YAML is editable.

## Consequences

- No version or feature-gate detection is needed for the wizard.
- The form stays small; advanced users still have full control through the Review step.
