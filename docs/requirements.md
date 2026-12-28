# certdeck — Requirements

> Product name: **certdeck**. Used for the image (`ghcr.io/<owner>/certdeck`), Helm chart, API group (`certdeck.io`), labels and annotations.
> Status: v1 specification. This document is the source of truth for implementation. Deviations require an ADR in `docs/adr/`.

## 1. Purpose

certdeck is a web UI for [cert-manager](https://cert-manager.io). It lets users fully manage cert-manager resources (Certificates, CertificateRequests, Issuers, ClusterIssuers) in the cluster it runs on. Users can create their own CA-based issuers from self-signed CAs, and import and export CAs and regular certificates.

Guiding principles:

- **No extra data backend.** All state lives in the Kubernetes API: cert-manager CRDs, core Secrets, and the app's own CRDs. No database, no persistent volume.
- **Slim.** Small codebase, a single container image, a single Helm chart.
- **cert-manager-native.** Wherever cert-manager can do a job (key generation, signing, rotation), the app creates cert-manager resources instead of doing the crypto itself. The app only handles crypto for **import, export and parsing**.
- **Look and feel like [alirionx/capi-navigator](https://github.com/alirionx/capi-navigator).**

## 2. Scope

### 2.1 In scope (v1)

- Management of `Certificate`, `CertificateRequest`, `Issuer`, `ClusterIssuer` (cert-manager.io/v1)
- Read-only view of ACME `Order` and `Challenge` (acme.cert-manager.io/v1) for troubleshooting
- CA wizard (self-signed root CA, intermediate CA) → CA Issuer / ClusterIssuer
- Import and export of CAs and certificates (PEM, ZIP bundle; PKCS#12 deferred, ADR-0001)
- cert-manager detection with a "disabled mode"
- Lightweight user management (local users + optional OIDC), stored as CRDs
- Docker image, Helm chart (Ingress + Gateway API HTTPRoute), GitHub Actions CI + release

### 2.2 Out of scope (v1)

- Roles or permissions per user (everyone who is logged in can do everything)
- Multi-cluster management (only the cluster the app runs in, or the current kubeconfig context locally)
- Audit log
- Form-based creation for Vault, Venafi or external issuers (these work via the YAML editor)
- trust-manager / Bundle resources
- Live push updates (SSE/WebSocket). v1 uses polling.
- UI languages other than English

## 3. Runtime environment and modes

### 3.1 Execution modes

| Mode | Detection | Kubernetes access | Auth |
|---|---|---|---|
| **In-cluster** | `KUBERNETES_SERVICE_HOST` is set and the service account token exists | ServiceAccount of the pod | **Required** (local users + optional OIDC) |
| **Local** | Otherwise | Current kubeconfig context (`KUBECONFIG` or `~/.kube/config`) | **Disabled.** A banner shows "Local mode — authentication disabled" |

The release namespace is read from `POD_NAMESPACE` (default `certdeck`). With authentication disabled, the user and OIDC endpoints return `409 AUTH_DISABLED` and the corresponding settings pages show an info card (ADR-0002).

- FR-MODE-1: The mode is detected automatically at startup. The env var `AUTH_MODE=enabled|disabled|auto` (default `auto`) overrides it. `disabled` in-cluster logs a prominent warning.
- FR-MODE-2: All Kubernetes calls use the app's own identity (ServiceAccount or kubeconfig). No impersonation of end users.

### 3.2 cert-manager detection and disabled mode

- FR-CM-1: On startup, and then every 30 s, the backend checks via the discovery API that the groups `cert-manager.io/v1` (certificates, certificaterequests, issuers, clusterissuers) and `acme.cert-manager.io/v1` are served. Optionally, it reports the cert-manager version from the `cert-manager` Deployment label `app.kubernetes.io/version` if readable (best effort, not required).
- FR-CM-2: If cert-manager CRDs are missing, the app runs in **disabled mode**:
  - A prominent warning banner is shown on every page.
  - All cert-manager views and actions are disabled (navigation items greyed out, API returns `503` with error code `CERT_MANAGER_NOT_INSTALLED`).
  - Login, user management and settings remain usable.
  - An install guide card is shown with copyable commands:
    ```bash
    helm repo add jetstack https://charts.jetstack.io --force-update
    helm install cert-manager jetstack/cert-manager \
      --namespace cert-manager --create-namespace \
      --set crds.enabled=true
    ```
    plus a link to the official installation docs.
  - A "Re-check" button triggers detection immediately. When cert-manager appears, the app leaves disabled mode without a restart.
- FR-CM-3: `GET /api/v1/system/status` returns `{ mode, authEnabled, certManager: { installed, version?, missingResources[] }, appVersion }`.

## 4. Functional requirements — cert-manager resources

### 4.1 General (all resource types)

- FR-GEN-1: **List views** use Vuetify data tables with a namespace filter (multi-select, "All namespaces" default), text search, status filter (Ready / Not ready / Unknown), sortable columns and pagination.
- FR-GEN-2: **Detail views** show: metadata (name, namespace, labels, annotations, age), spec summary, status conditions (type, status, reason, message, lastTransitionTime), related Kubernetes Events, and related resources as links (e.g. Certificate → Secret, CertificateRequests, Issuer).
- FR-GEN-3: **YAML tab** with the Monaco editor: read-only view of the full object, and an "Edit YAML" mode that does server-side validation (dry-run `dryRun=All`) before saving. `managedFields` are hidden by default.
- FR-GEN-4: **Create** via a form (where defined below) and via "Create from YAML".
- FR-GEN-5: **Delete** with a confirmation dialog (type the resource name for cluster-scoped and CA resources).
- FR-GEN-6: Data refreshes by polling (default every 10 s, paused when the browser tab is hidden) and through a manual refresh button.
- FR-GEN-7: Kubernetes API errors are shown with their message (e.g. admission webhook rejections) and never swallowed.

### 4.2 Dashboard

- FR-DASH-1: Tiles: number of Certificates (Ready / Not ready), Issuers, ClusterIssuers, pending CertificateRequests (awaiting approval).
- FR-DASH-2: "Expiring soon" list: certificates (cert-manager-managed and imported) that expire within N days (default 30, configurable via Helm value `ui.expiryWarningDays`), sorted by expiry.
- FR-DASH-3: "Problems" list: Certificates and Issuers whose `Ready` condition is not `True`, with the reason.

### 4.3 Certificates

- FR-CERT-1: List columns: name, namespace, ready, secret name, issuer (kind/name), DNS names (truncated), not-after, renewal time, age.
- FR-CERT-2: Detail: parsed X.509 information from the referenced secret's `tls.crt`: subject, issuer DN, SANs (DNS, IP, URI, email), serial number, not-before / not-after, key algorithm and size, signature algorithm, SHA-1/SHA-256 fingerprints, key usages, extended key usages, isCA / path length, and the full chain (each certificate in `tls.crt` and `ca.crt`).
- FR-CERT-3: Create form fields: name, namespace, secretName, issuerRef (picker of existing Issuers in the namespace + ClusterIssuers), commonName, dnsNames, ipAddresses, uris, emailAddresses, subject (organizations, OUs, country, locality, …), duration, renewBefore, privateKey (algorithm RSA/ECDSA/Ed25519, size, encoding, rotationPolicy — default `Always`), usages, isCA, secretTemplate (labels/annotations), additionalOutputFormats, keystores (pkcs12 with password Secret reference).
- FR-CERT-4: Edit via the same form (prefilled) or YAML.
- FR-CERT-5: **Renew** action: same behaviour as `cmctl renew`. Sets the `Issuing` condition on the Certificate status (status subresource patch).
- FR-CERT-6: Delete Certificate with an option (checkbox, default off) to also delete the generated Secret.
- FR-CERT-7: Export (see §6).

### 4.4 CertificateRequests

- FR-CR-1: List columns: name, namespace, approved / denied, ready, issuer, requestor (`spec.username`), age.
- FR-CR-2: Detail: decoded CSR (subject, SANs, key algorithm, requested usages), issued certificate (parsed as in FR-CERT-2) if present.
- FR-CR-3: **Approve** / **Deny** actions with a mandatory reason and message (set the `Approved` / `Denied` condition via the status subresource, like `cmctl approve/deny`).
- FR-CR-4: Delete. Creating CertificateRequests manually is possible via YAML only.

### 4.5 Issuers and ClusterIssuers

- FR-ISS-1: List columns: name, namespace (Issuer only), type (SelfSigned / CA / ACME / Vault / Venafi / other), ready, status message, age.
- FR-ISS-2: Detail: type-specific summary. For CA issuers, the parsed CA certificate from the referenced secret plus a list of Certificates issued by this issuer. For ACME, the server, email, account status and solvers.
- FR-ISS-3: Form-based creation for:
  - **SelfSigned**
  - **CA** (select existing TLS secret containing a CA, or start the CA wizard, §5)
  - **ACME**: server presets (Let's Encrypt production, Let's Encrypt staging, custom URL), email, private key secret name, solvers:
    - HTTP-01 via Ingress (`ingressClassName`) or via Gateway API (`parentRefs`)
    - DNS-01 for common providers: Cloudflare, Route53, Azure DNS, Google Cloud DNS, RFC2136, plus "webhook / other" via YAML snippet. Credentials are referenced via secret pickers; an inline "create secret" dialog is offered.
    - Optional solver selectors (dnsZones, dnsNames).
- FR-ISS-4: All other issuer types (Vault, Venafi, external issuers) are created via YAML with a starter template.
- FR-ISS-5: For ClusterIssuers, the UI shows that referenced secrets must live in the **cluster resource namespace** (Helm value `certManager.clusterResourceNamespace`, default `cert-manager`). Secret pickers for ClusterIssuers are scoped to that namespace.

### 4.6 ACME Orders and Challenges (read-only)

- FR-ACME-1: List and detail views for Orders and Challenges, linked from the related CertificateRequest. State, reason, URL, DNS name, solver type, presented, processing.
- FR-ACME-2: Delete (to force a retry), with a confirmation dialog.

## 5. CA wizard (own issuers from self-signed CAs)

CA creation is **cert-manager-native**: the app never generates CA keys itself.

- FR-CA-1: Wizard steps:
  1. **Scope**: namespaced (`Issuer` in namespace X) or cluster-wide (`ClusterIssuer`; CA secret in the cluster resource namespace).
  2. **Type**: Root CA (self-signed) or Intermediate CA (signed by an existing CA Issuer/ClusterIssuer).
  3. **Subject and key**: commonName (required), organization, OU, country, locality; key algorithm (default ECDSA P-256; options RSA 2048/3072/4096, ECDSA P-384, Ed25519); duration (default root 87600h = 10 y, intermediate 43800h = 5 y); renewBefore. No pathLen / name constraints fields; name constraints can be added in the Review step (ADR-0004).
  4. **Review**: shows the YAML of all objects that will be created; the user can edit before applying.
- FR-CA-2: Resources created for a root CA:
  - A shared bootstrap `ClusterIssuer` `certdeck-selfsigned` (`selfSigned: {}`), created on first use if missing (or a namespaced `Issuer` for the namespaced scope, named `<ca-name>-selfsigned`).
  - A `Certificate` with `isCA: true` issued by the bootstrap issuer, secret name `<ca-name>-ca`.
  - A CA `Issuer`/`ClusterIssuer` `<ca-name>` referencing that secret.
- FR-CA-3: For an intermediate CA, the `Certificate` (`isCA: true`) is issued by the selected parent CA issuer; then a CA issuer is created for it.
- FR-CA-4: All created objects get labels `app.kubernetes.io/managed-by: certdeck` and `certdeck.io/ca: <ca-name>`. The CA detail page shows the whole group (bootstrap issuer, CA certificate, CA issuer, issued certificates).
- FR-CA-5: The wizard waits for the CA Certificate to become Ready and the issuer to become Ready (with progress shown) and reports failures with the condition message.

## 6. Import and export

Crypto handling happens in the backend. Key material is held in memory only for the duration of the request and is never logged.

### 6.1 Supported formats

| Format | Import | Export |
|---|---|---|
| PEM (certificate, chain, private key; PKCS#1/PKCS#8/SEC1 keys) | ✓ (file upload or paste) | ✓ (individual files: `tls.crt`, `tls.key`, `ca.crt`, `fullchain.pem`) |
| PKCS#12 / `.pfx` / `.p12` | deferred (ADR-0001) | deferred (ADR-0001) |
| ZIP bundle | — | ✓ (`tls.crt`, `tls.key`, `ca.crt`, `fullchain.pem`, `README.txt`) |

Encrypted PEM private keys are accepted on import when a passphrase is provided.

### 6.2 Import

- FR-IMP-1: **Import CA**: upload certificate + key (PEM) and optional chain. Validation:
  - certificate parses, `basicConstraints.cA = true` (warning, not an error, if missing; the user must confirm),
  - private key matches the certificate public key,
  - chain order is valid (warning if not),
  - expiry is shown; expired CAs need explicit confirmation.
  Result: a `kubernetes.io/tls` Secret (`tls.crt` = CA cert (+ chain), `tls.key`, `ca.crt` = root if available) in the chosen namespace (cluster resource namespace for ClusterIssuers), and optionally a CA `Issuer` / `ClusterIssuer` created in the same step.
- FR-IMP-2: **Import certificate**: upload certificate + key (+ chain) → `kubernetes.io/tls` Secret in a chosen namespace. Same key-match and parse validation. Certificates without a key can be imported as a CA-only/trust secret (`ca.crt` only, type `Opaque`).
- FR-IMP-3: Imported secrets get labels `app.kubernetes.io/managed-by: certdeck`, `certdeck.io/imported: "true"` and annotations with the subject, notAfter and SHA-256 fingerprint (for quick display without parsing).
- FR-IMP-4: An **"Imported certificates"** view lists all secrets with the `imported` label (name, namespace, subject, notAfter, isCA, has key) with detail (parsed as FR-CERT-2), export and delete. Imported certificates are included in the dashboard "Expiring soon" list.
- FR-IMP-5: Upload size limit 1 MiB per request. Existing secrets are never overwritten silently: the user must confirm an overwrite.

### 6.3 Export

- FR-EXP-1: Export is available on Certificates (from their secret), CA issuers (their CA secret) and imported certificates.
- FR-EXP-2: Export of **certificate / chain only** (no key) needs no confirmation.
- FR-EXP-3: Export **including the private key**:
  - Private keys are **never displayed** in the UI.
  - A confirmation dialog explains the risk.
  - For CA keys (isCA = true), there is an extra warning and the user must type the CA name to confirm.
- FR-EXP-4: *(deferred, ADR-0001)* PKCS#12 export requires a password (min. 8 characters, entered twice); an optional friendly name (default: resource name).
- FR-EXP-5: Export is a `POST` request (options and any password are in the body, never in the URL) that returns the file as a download with a sensible filename (`<namespace>_<name>.<ext>`).

## 7. User management and authentication (in-cluster mode)

No roles: every authenticated user can do everything, including user management and OIDC settings.

### 7.1 Custom resources (API group `certdeck.io`, version `v1alpha1`, namespaced in the release namespace)

**User**
```yaml
apiVersion: certdeck.io/v1alpha1
kind: User
metadata:
  name: jdoe                      # = username (DNS-1123 compatible, lowercase)
spec:
  displayName: Jane Doe
  email: jane@example.com
  source: local                   # local | oidc
  disabled: false
  passwordSecretRef:              # only for source=local
    name: certdeck-user-jdoe
    key: passwordHash
  oidc:                           # only for source=oidc
    subject: "00u1abc..."         # OIDC "sub"
    issuer: https://idp.example.com
status:
  lastLoginAt: "2026-11-28T10:00:00Z"
  passwordChangedAt: "2026-11-01T09:00:00Z"
```

**OIDCProvider** (singleton, name `default`)
```yaml
apiVersion: certdeck.io/v1alpha1
kind: OIDCProvider
metadata:
  name: default
spec:
  enabled: true
  displayName: "Sign in with Keycloak"
  issuerURL: https://idp.example.com/realms/main
  clientID: certdeck
  clientSecretRef:
    name: certdeck-oidc
    key: clientSecret
  redirectURL: https://certs.example.com/api/v1/auth/oidc/callback   # optional, derived from request if empty
  scopes: [openid, profile, email]
  usernameClaim: preferred_username      # fallback: email, then sub
  autoProvision: true                    # create a User CR on first login
  allowedGroups: []                      # optional login restriction (not roles)
  groupsClaim: groups
  allowedEmailDomains: []                # optional login restriction
```

- FR-AUTH-1: Password hashes (argon2id) are stored in a per-user Secret referenced from the User CR, never in the CR itself. The secret is owned by the User CR (ownerReference) so it is garbage-collected on delete.
- FR-AUTH-2: The OIDC client secret lives in a Secret referenced from the OIDCProvider CR.
- FR-AUTH-3: The CRDs ship with the Helm chart (`crds/` folder) and with a `printerColumns` definition (display name, source, disabled, last login).

### 7.2 Local login

- FR-AUTH-10: Login form with username + password. Rate limiting: max. 10 failed attempts per IP+username per 15 minutes (in-memory, per replica).
- FR-AUTH-11: Password policy: min. 12 characters. No other complexity rules.
- FR-AUTH-12: Users can change their own password (current password required).
- FR-AUTH-13: Generic error message on failed login ("Invalid username or password").

### 7.3 OIDC login

- FR-AUTH-20: Authorization Code flow with PKCE, `state` and `nonce`. Discovery via `issuerURL/.well-known/openid-configuration`.
- FR-AUTH-21: If OIDC is enabled, the login page shows an "Sign in with <displayName>" button in addition to the local form. Helm value `auth.local.enabled` (default `true`) can hide the local form (local login API is then disabled too).
- FR-AUTH-22: On successful login, the user is matched by `issuer + sub`. If not found and `autoProvision` is true, a User CR with `source: oidc` is created. If `autoProvision` is false, unknown users are rejected with a clear message.
- FR-AUTH-23: `allowedGroups` / `allowedEmailDomains`, if set, restrict who may log in.
- FR-AUTH-24: OIDC settings can be edited in the UI (Settings → Authentication), including a "Test discovery" button. Helm values can preconfigure the OIDCProvider CR (created by the app on startup only if it does not exist yet; the UI is the source of truth afterwards, ADR-0003).

### 7.4 Sessions

- FR-AUTH-30: Sessions are stateless, encrypted and signed cookies (`@fastify/secure-session` or equivalent). The session key is read from a Secret (`<release>-session-key`); if missing, the app generates it at startup and creates the Secret, so multiple replicas share it.
- FR-AUTH-31: Cookie flags: `HttpOnly`, `Secure` (unless `AUTH_INSECURE_COOKIES=true` for plain-HTTP testing), `SameSite=Lax`, path `/`. Absolute session lifetime 12 h (Helm value `auth.sessionTTL`), idle timeout 2 h.
- FR-AUTH-32: On every authenticated request, the backend checks the User CR (via a short-lived in-memory cache, ≤ 30 s). Disabled or deleted users are logged out.
- FR-AUTH-33: CSRF protection: `SameSite=Lax` plus a required custom header (`X-Requested-With: certdeck`) on all mutating API requests.
- FR-AUTH-34: Logout clears the session (and does an RP-initiated logout at the IdP if `end_session_endpoint` exists and the user logged in via OIDC).

### 7.5 User management UI

- FR-USR-1: List users (username, display name, email, source, disabled, last login).
- FR-USR-2: Create local users (username, display name, email, initial password or "generate password" which is shown once).
- FR-USR-3: Edit display name / email / disabled; reset password for local users.
- FR-USR-4: Delete users. The UI prevents deleting or disabling yourself, and prevents removing the last enabled local user unless OIDC is enabled and working.

### 7.6 Bootstrap of the first user

- FR-BOOT-1: On startup, if no User CR exists, the app creates a local user from the bootstrap Secret `<release>-bootstrap-admin` (keys `username`, `password`).
- FR-BOOT-2: The Helm chart either references an existing secret (`auth.bootstrapAdmin.existingSecret`) or the app generates the Secret with username `admin` and a random 24-char password if it does not exist.
- FR-BOOT-3: `NOTES.txt` prints the `kubectl` command to read the bootstrap password. The UI shows a hint to change the password on first login of the bootstrap user.

## 8. UI / design

- FR-UI-1: Visual design, layout and component style follow **alirionx/capi-navigator**: Vue 3 + Vuetify 4, navigation drawer on the left, app bar with namespace context, user menu and theme switch, data tables, Monaco for YAML. Before building the UI, Claude Code must clone or read the capi-navigator repository and reuse its theme definition (colors, typography, density), layout components and table/detail page patterns.
- FR-UI-2: Light and dark theme (dark by default, ADR-0006; toggle stored in `localStorage`).
- FR-UI-3: Navigation: Dashboard · Certificates · Certificate Requests · Issuers · Cluster Issuers · CAs · Imported Certificates · ACME (Orders, Challenges) · Settings (Users, Authentication, About/System).
- FR-UI-4: Global banners: disabled mode (FR-CM-2), local mode (FR-MODE-1), bootstrap password hint (FR-BOOT-3).
- FR-UI-5: Status chips with consistent colors: Ready = success, Not ready = error, Unknown/Pending = warning; expiry chips coloured by remaining days (< 7 d error, < 30 d warning).
- FR-UI-6: Accessible (keyboard navigation, labelled inputs, sufficient contrast in both themes).
- FR-UI-7: All UI text, docs and code comments are in English.
- FR-UI-8: The running certdeck version is shown small and unobtrusively at the bottom of the navigation drawer and links to About/System.

## 9. Backend API (sketch)

REST, JSON, prefix `/api/v1`, OpenAPI 3.1 generated from Zod schemas, served at `/api/docs` (only when `API_DOCS_ENABLED=true`).

```
GET    /system/status
POST   /system/recheck
GET    /healthz | /readyz                          (outside /api/v1)

POST   /auth/login | /auth/logout
GET    /auth/me
POST   /auth/password
GET    /auth/oidc/login | /auth/oidc/callback

GET    /namespaces
GET    /dashboard

GET|POST              /certificates                 ?namespace=
GET|PUT|DELETE        /certificates/:ns/:name       (DELETE ?deleteSecret=true)
POST                  /certificates/:ns/:name/renew
POST                  /certificates/:ns/:name/export

GET                   /certificaterequests
GET|DELETE            /certificaterequests/:ns/:name
POST                  /certificaterequests/:ns/:name/approve | /deny

GET|POST              /issuers
GET|PUT|DELETE        /issuers/:ns/:name
GET|POST              /clusterissuers
GET|PUT|DELETE        /clusterissuers/:name

POST                  /cas                          (wizard: creates the object set)
GET                   /cas | /cas/:scope/:name

POST                  /import/ca | /import/certificate      (multipart)
GET                   /imported
GET|DELETE            /imported/:ns/:name
POST                  /imported/:ns/:name/export

GET                   /acme/orders | /acme/challenges (+ /:ns/:name, DELETE)
GET                   /events?kind=&namespace=&name=
GET                   /secrets?namespace=&type=kubernetes.io/tls   (metadata only, never data)

POST                  /yaml/apply                   (body: yaml, dryRun flag)

GET|POST              /users
GET|PUT|DELETE        /users/:name
POST                  /users/:name/password
GET|PUT               /settings/oidc
POST                  /settings/oidc/test
```

- FR-API-1: Secret contents are never returned by any generic endpoint. Key material leaves the backend only through the explicit export endpoints.
- FR-API-2: Errors use one shape: `{ code, message, details? }`. Kubernetes `Status` errors are mapped through with their HTTP status.

## 10. Kubernetes RBAC (ServiceAccount)

Default (all namespaces) — ClusterRole:

| API group | Resources | Verbs |
|---|---|---|
| `cert-manager.io` | certificates, certificaterequests, issuers, clusterissuers | get, list, watch, create, update, patch, delete |
| `cert-manager.io` | certificates/status | patch, update (renew) |
| `cert-manager.io` | certificaterequests/status | patch, update (approve/deny) |
| `cert-manager.io` | signers (resourceNames `issuers.cert-manager.io/*`, `clusterissuers.cert-manager.io/*`) | approve |
| `acme.cert-manager.io` | orders, challenges | get, list, watch, delete |
| `""` | secrets | get, list, watch, create, update, patch, delete |
| `""` | events, namespaces | get, list, watch |
| `apps` | deployments (resourceNames `cert-manager` only, ADR-0005) | get (version detection, optional) |

Release namespace — Role: `certdeck.io` users, oidcproviders (all verbs + status); secrets (for user password hashes, session key, bootstrap).

- FR-RBAC-1: Helm value `rbac.namespaces: []` (empty = all). If set, the chart creates a Role + RoleBinding per listed namespace instead of the namespaced parts of the ClusterRole. The cluster resource namespace is always added automatically. ClusterIssuer and Namespace permissions stay in a (smaller) ClusterRole. The backend reads the same list (env `WATCH_NAMESPACES`) and limits namespace pickers and list calls to it.

## 11. Packaging

### 11.1 Docker image

- FR-IMG-1: Multi-stage build; runtime based on `node:24-trixie-slim` (ADR-0007; or distroless node 24), non-root user (UID 10001), read-only root filesystem compatible.
- FR-IMG-2: One image serves the API and the built frontend (static files via `@fastify/static`, SPA fallback to `index.html`). Port `8080`.
- FR-IMG-3: Multi-arch: `linux/amd64`, `linux/arm64`. Target size < 250 MB compressed (what a node pulls; CI measures `docker save | gzip`).
- FR-IMG-4: OCI labels (source, version, revision, licenses).

### 11.2 Helm chart (`deploy/helm/certdeck`)

- FR-HELM-1: Contents: CRDs (`crds/`), Deployment, Service (always), ServiceAccount, ClusterRole/Role + bindings, optional Ingress, optional HTTPRoute, NOTES.txt, `values.schema.json`.
- FR-HELM-2: Key values:
  ```yaml
  image: { repository: ghcr.io/<owner>/certdeck, tag: "", pullPolicy: IfNotPresent }
  replicaCount: 1
  certManager: { clusterResourceNamespace: cert-manager }
  rbac: { create: true, namespaces: [] }
  auth:
    mode: auto
    local: { enabled: true }
    sessionTTL: 12h
    bootstrapAdmin: { existingSecret: "" }
    oidc: { enabled: false, issuerURL: "", clientID: "", existingSecret: "", scopes: [openid, profile, email], ... }
  ui: { expiryWarningDays: 30 }
  service: { type: ClusterIP, port: 80 }
  ingress:
    enabled: false
    className: ""
    annotations: {}        # e.g. cert-manager.io/cluster-issuer: letsencrypt
    hosts: [{ host: certs.example.com, paths: [{ path: /, pathType: Prefix }] }]
    tls: []
  httpRoute:
    enabled: false
    annotations: {}
    parentRefs: [{ name: gateway, namespace: gateway-system, sectionName: https }]
    hostnames: [certs.example.com]
  resources: { requests: { cpu: 50m, memory: 128Mi }, limits: { memory: 256Mi } }
  podSecurityContext / securityContext: non-root, readOnlyRootFilesystem, drop ALL, seccomp RuntimeDefault
  nodeSelector / tolerations / affinity / podAnnotations / extraEnv
  ```
- FR-HELM-3: Liveness `/healthz`, readiness `/readyz` (ready when the Kubernetes API is reachable; cert-manager missing does **not** make the pod unready).
- FR-HELM-4: The chart does **not** install cert-manager and has no dependency on it.
- FR-HELM-5: `helm lint` and `helm template` with default values and with ingress/httpRoute enabled pass and validate with `kubeconform` (incl. Gateway API CRD schemas).

## 12. CI/CD (GitHub Actions)

- FR-CI-1: `.github/workflows/ci.yaml` on pull requests and pushes to `main`:
  - `pnpm install --frozen-lockfile`
  - lint (ESLint + Prettier check), typecheck (`vue-tsc`, `tsc`)
  - unit tests (Vitest) with a coverage threshold (≥ 70 % lines for `apps/backend` and `packages/shared`)
  - frontend + backend build
  - `helm lint`, `helm template` + `kubeconform`
  - Docker build (no push)
- FR-CI-2: `.github/workflows/release.yaml` on tags `vX.Y.Z`:
  - verify the tag matches `version` and `appVersion` in `Chart.yaml` and `package.json` version
  - build and push the multi-arch image to `ghcr.io/<owner>/certdeck:X.Y.Z` and `:latest` (buildx, provenance + SBOM)
  - package the Helm chart and push it to `oci://ghcr.io/<owner>/charts`
  - create a GitHub Release with auto-generated notes and the packaged chart `.tgz` attached
- FR-CI-3: Actions are pinned to commit SHAs; workflows use minimal `permissions`.

## 13. Non-functional requirements

- NFR-SEC-1: No key material, passwords, tokens or secret data in logs. Structured JSON logging (pino) with redaction paths.
- NFR-SEC-2: Security headers via `@fastify/helmet` (CSP compatible with Vuetify and Monaco; no inline scripts).
- NFR-SEC-3: All request bodies are validated with Zod; Kubernetes names are validated as DNS-1123.
- NFR-SEC-4: Dependency scanning via Renovate or Dependabot (config included).
- NFR-PERF-1: List endpoints for up to 2,000 Certificates in < 1 s on the backend (single list call per resource type, no N+1 secret reads in lists; parse secrets only in detail views, expiry for lists comes from `status.notAfter` or import annotations).
- NFR-OPS-1: Graceful shutdown on SIGTERM. Config only via env vars (12-factor), documented in `docs/configuration.md`.
- NFR-COMP-1: Supports cert-manager ≥ 1.15 and Kubernetes ≥ 1.29.
- NFR-DX-1: Local dev: `pnpm dev` starts backend (watch) + Vite dev server with proxy; a `scripts/kind-up.sh` creates a kind cluster with cert-manager for manual testing.

## 14. Milestones (suggested implementation order)

1. **M0 Scaffold**: monorepo, lint/format/test setup, Fastify + Vue/Vuetify skeleton with the capi-navigator layout and theme, Dockerfile, CI workflow.
2. **M1 Read-only**: kube client, mode + cert-manager detection, disabled mode, dashboard, list + detail + YAML view for all resource types, X.509 parsing.
3. **M2 Write**: create/edit/delete forms, YAML apply with dry-run, renew, approve/deny.
4. **M3 CAs and crypto**: CA wizard, import (PEM/PKCS#12), imported certificates view, export (PEM/ZIP/PKCS#12).
5. **M4 Auth**: CRDs, local users, bootstrap, sessions, user management, OIDC.
6. **M5 Helm**: chart with RBAC variants, Ingress, HTTPRoute, schema, NOTES.
7. **M6 Release**: release workflow, README, docs.

## 15. Acceptance criteria (v1)

- On a fresh kind cluster **without** cert-manager, the app installs via Helm, the login works, and disabled mode with install instructions is shown. After installing cert-manager, the app switches to normal mode within 30 s without a restart.
- A user can create a root CA via the wizard, issue a certificate from it via the form, see the parsed certificate, renew it, and export it as PEM and ZIP (PKCS#12 deferred, ADR-0001).
- A user can import an external CA (PEM, ADR-0001) and create a ClusterIssuer from it in one flow.
- A user can create a Let's Encrypt staging ACME ClusterIssuer with an HTTP-01 Ingress solver via the form.
- With OIDC configured (e.g. Dex or Keycloak), a new user can log in and is auto-provisioned as a User CR.
- `helm template` with `ingress.enabled=true` and with `httpRoute.enabled=true` produces valid manifests.
- Pushing tag `v0.1.0` publishes the image and the OCI chart to ghcr.io and creates a GitHub release.
