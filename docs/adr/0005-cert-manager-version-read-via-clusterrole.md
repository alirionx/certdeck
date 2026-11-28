# 0005 — Read the cert-manager version through the ClusterRole

- Status: accepted
- Date: 2026-11-28
- Affects: §10 (RBAC table, `apps/deployments`), FR-HELM-4, §15

## Context

§10 grants `get` on the `cert-manager` Deployment through a Role in the `cert-manager`
namespace. On a cluster without cert-manager (the first acceptance criterion in §15), that
namespace does not exist, so the Role cannot be created and `helm install` fails.

## Decision

The rule moves into the chart's ClusterRole, limited with `resourceNames: [cert-manager]` to
Deployments named `cert-manager`. The namespace the backend reads is configured with
`certManager.namespace` (`CERT_MANAGER_NAMESPACE`).

## Consequences

- The chart installs on clusters without cert-manager, as §15 requires.
- certdeck can read Deployments named `cert-manager` in any namespace. They contain no secrets,
  and version detection stays best effort.
