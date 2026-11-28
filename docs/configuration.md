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

## Helm values

The chart (`deploy/helm/certdeck`) sets the variables above from its values. Every value is
described in [`values.yaml`](../deploy/helm/certdeck/values.yaml) and validated by
`values.schema.json`. The chart does not install cert-manager (FR-HELM-4).

| Helm value                             | Environment variable         | Notes                                                             |
| -------------------------------------- | ---------------------------- | ----------------------------------------------------------------- |
| –                                      | `POD_NAMESPACE`              | Downward API (`metadata.namespace`): the release namespace.       |
| – (chart fullname)                     | `RELEASE_NAME`               | Prefix of `<fullname>-session-key`, `<fullname>-bootstrap-admin`. |
| `logLevel` (`info`)                    | `LOG_LEVEL`                  |                                                                   |
| `apiDocs.enabled` (`false`)            | `API_DOCS_ENABLED`           |                                                                   |
| `auth.mode` (`auto`)                   | `AUTH_MODE`                  | `NOTES.txt` warns when `disabled`.                                |
| `auth.local.enabled` (`true`)          | `AUTH_LOCAL_ENABLED`         |                                                                   |
| `auth.sessionTTL` (`12h`)              | `AUTH_SESSION_TTL`           |                                                                   |
| `auth.sessionIdleTimeout` (`2h`)       | `AUTH_SESSION_IDLE_TIMEOUT`  |                                                                   |
| `auth.insecureCookies` (`false`)       | `AUTH_INSECURE_COOKIES`      | Testing over plain HTTP only.                                     |
| `auth.bootstrapAdmin.existingSecret`   | `BOOTSTRAP_ADMIN_SECRET`     | Set only when non-empty; otherwise the app generates the Secret.  |
| `certManager.clusterResourceNamespace` | `CLUSTER_RESOURCE_NAMESPACE` | Also always gets a Role when `rbac.namespaces` is set.            |
| `certManager.namespace`                | `CERT_MANAGER_NAMESPACE`     | cert-manager Deployment whose version label is read (FR-CM-1).    |
| `rbac.namespaces` (`[]`)               | `WATCH_NAMESPACES`           | Comma-joined; set only when non-empty.                            |
| `ui.expiryWarningDays` (`30`)          | `EXPIRY_WARNING_DAYS`        |                                                                   |
| `extraEnv`                             | any                          | Appended to the container environment.                            |

Values without an environment variable: `image.*`, `imagePullSecrets`, `replicaCount`,
`serviceAccount.*`, `rbac.create`, `service.*`, `ingress.*`, `httpRoute.*`,
`resources`, `podSecurityContext`, `securityContext`, `podAnnotations`, `podLabels`,
`nodeSelector`, `tolerations`, `affinity`.

### OIDC preset (ADR-0003)

When `auth.oidc.enabled` is `true`, the chart passes the following variables, and the app creates
the `OIDCProvider` `default` from them on startup **only if it does not exist yet**. Afterwards the
UI (Settings → Authentication) is the source of truth: changing these values later has no effect.

| Helm value (`auth.oidc.*`)             | Environment variable                | Notes                                                  |
| -------------------------------------- | ----------------------------------- | ------------------------------------------------------ |
| `enabled`                              | `OIDC_PRESET_ENABLED`               | Always `true` when set; nothing else is set otherwise. |
| `displayName` (`Sign in with SSO`)     | `OIDC_PRESET_DISPLAY_NAME`          |                                                        |
| `issuerURL`                            | `OIDC_PRESET_ISSUER_URL`            | Required.                                              |
| `clientID`                             | `OIDC_PRESET_CLIENT_ID`             | Required.                                              |
| `existingSecret`                       | `OIDC_PRESET_CLIENT_SECRET_NAME`    | Secret in the release namespace; only if set.          |
| `existingSecretKey` (`clientSecret`)   | `OIDC_PRESET_CLIENT_SECRET_KEY`     | Only if `existingSecret` is set.                       |
| `redirectURL`                          | `OIDC_PRESET_REDIRECT_URL`          | Only if set; otherwise derived from the request.       |
| `scopes` (`[openid, profile, email]`)  | `OIDC_PRESET_SCOPES`                | Comma-joined.                                          |
| `usernameClaim` (`preferred_username`) | `OIDC_PRESET_USERNAME_CLAIM`        |                                                        |
| `groupsClaim` (`groups`)               | `OIDC_PRESET_GROUPS_CLAIM`          |                                                        |
| `autoProvision` (`true`)               | `OIDC_PRESET_AUTO_PROVISION`        |                                                        |
| `allowedGroups` (`[]`)                 | `OIDC_PRESET_ALLOWED_GROUPS`        | Comma-joined; only if non-empty.                       |
| `allowedEmailDomains` (`[]`)           | `OIDC_PRESET_ALLOWED_EMAIL_DOMAINS` | Comma-joined; only if non-empty.                       |

### RBAC (FR-RBAC-1)

- `rbac.namespaces: []` (default): one ClusterRole with all permissions of requirements §10.
- `rbac.namespaces: [a, b]`: a Role + RoleBinding in `a`, `b` and the cluster resource namespace
  for Certificates, CertificateRequests, Issuers, ACME Orders/Challenges and Secrets; a smaller
  ClusterRole keeps ClusterIssuers, signer approval and read access to events and namespaces.
  All listed namespaces and the cluster resource namespace must exist before installing.
- Always: a Role in the release namespace for `users`/`oidcproviders.certdeck.io` and Secrets.
  The ClusterRole allows `get` on Deployments named `cert-manager` (version display, ADR-0005), so
  the chart also installs before cert-manager.
- `rbac.create: false` creates none of these objects.
