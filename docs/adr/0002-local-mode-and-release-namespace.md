# 0002 — Local mode: user management and release namespace

- Status: accepted
- Date: 2026-11-28
- Affects: §3.1, §7, FR-UI-3

## Context

In local mode authentication is disabled, and the certdeck CRDs (`User`, `OIDCProvider`) are
usually not installed in the development cluster. The specification does not say what the
Settings → Users / Authentication pages do in that case, nor which namespace is the "release
namespace" outside a pod.

## Decision

- The release namespace is read from `POD_NAMESPACE` (set by the Helm chart via the downward API).
  Outside a pod it defaults to `certdeck`.
- When authentication is disabled, the user and OIDC endpoints return
  `409 AUTH_DISABLED` and the Settings → Users / Authentication pages show an info card
  ("Authentication is disabled in local mode") instead of the forms. About/System keeps working.
- When authentication is enabled but the certdeck CRDs are missing, the backend fails readiness
  with a clear log message (the chart always installs them).

## Consequences

- Local development does not require installing the app CRDs.
- The behaviour is explicit and testable instead of surfacing raw 404s from the Kubernetes API.
