# 0003 — OIDC preconfiguration is applied by the app, not by Helm

- Status: accepted
- Date: 2026-11-28
- Affects: FR-AUTH-24

## Context

FR-AUTH-24 wants Helm values to preconfigure the `OIDCProvider` CR, created only if it does not
exist yet, with the UI as the source of truth afterwards. Helm cannot express "create once, never
touch again" reliably: a templated resource is owned by the release and is overwritten on every
upgrade (or deleted on uninstall); `lookup` does not work with `helm template` or GitOps tools.

## Decision

The chart passes the OIDC values to the pod as environment variables (`OIDC_PRESET_*`; the client
secret only as a Secret reference). On startup, the backend creates the `OIDCProvider` `default`
from these values **only if it does not exist**. It never updates an existing object.

## Consequences

- Behaviour matches the requirement for `helm install`, `helm upgrade`, `helm template` and GitOps.
- Changing the Helm values later has no effect once the CR exists; this is documented in
  `values.yaml` and `docs/configuration.md`.
