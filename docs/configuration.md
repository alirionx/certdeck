# Configuration

certdeck is configured only through environment variables (NFR-OPS-1). The Helm chart sets them
from its values; for local development, put them into `.env.local` (see `.env.example`).

## Runtime

| Variable           | Default     | Description                                                                                     |
| ------------------ | ----------- | ----------------------------------------------------------------------------------------------- |
| `PORT`             | `8080`      | HTTP port.                                                                                      |
| `HOST`             | `0.0.0.0`   | Listen address.                                                                                 |
| `LOG_LEVEL`        | `info`      | `fatal`, `error`, `warn`, `info`, `debug`, `trace`. Logs are JSON (pino); secrets are redacted. |
| `LOG_PRETTY`       | `false`     | Human-readable logs (development only).                                                         |
| `APP_VERSION`      | `0.0.0-dev` | Set by the image build.                                                                         |
| `STATIC_DIR`       | –           | Directory of the built SPA (`/app/public` in the image).                                        |
| `API_DOCS_ENABLED` | `false`     | Serve the OpenAPI UI at `/api/docs` and the spec at `/api/docs/json`.                           |

## Mode and authentication

| Variable                    | Default                     | Description                                                                                   |
| --------------------------- | --------------------------- | --------------------------------------------------------------------------------------------- |
| `AUTH_MODE`                 | `auto`                      | `auto`: enabled in-cluster, disabled locally. `enabled` / `disabled` override it (FR-MODE-1). |
| `AUTH_LOCAL_ENABLED`        | `true`                      | Local username/password login (FR-AUTH-21).                                                   |
| `AUTH_INSECURE_COOKIES`     | `false`                     | Drop the `Secure` cookie flag for plain-HTTP testing (FR-AUTH-31).                            |
| `AUTH_SESSION_TTL`          | `12h`                       | Absolute session lifetime.                                                                    |
| `AUTH_SESSION_IDLE_TIMEOUT` | `2h`                        | Idle timeout.                                                                                 |
| `RELEASE_NAME`              | `certdeck`                  | Prefix of the session key and bootstrap secrets.                                              |
| `POD_NAMESPACE`             | `certdeck`                  | Release namespace: users, OIDC settings and app secrets live here (ADR-0002).                 |
| `BOOTSTRAP_ADMIN_SECRET`    | `<release>-bootstrap-admin` | Secret with the first user's `username` / `password` (FR-BOOT-1).                             |

The mode is detected automatically: **in-cluster** when `KUBERNETES_SERVICE_HOST` is set and the
service account token is mounted, otherwise **local** (current kubeconfig context).

## cert-manager

| Variable                      | Default        | Description                                                                                             |
| ----------------------------- | -------------- | ------------------------------------------------------------------------------------------------------- |
| `CLUSTER_RESOURCE_NAMESPACE`  | `cert-manager` | Namespace of ClusterIssuer secrets (FR-ISS-5).                                                          |
| `WATCH_NAMESPACES`            | – (all)        | Comma-separated namespaces the app may use (FR-RBAC-1). The cluster resource namespace is always added. |
| `EXPIRY_WARNING_DAYS`         | `30`           | "Expiring soon" threshold on the dashboard (FR-DASH-2).                                                 |
| `CERT_MANAGER_CHECK_INTERVAL` | `30s`          | Interval of the cert-manager discovery check (FR-CM-1).                                                 |
