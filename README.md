# certdeck

A slim web UI for [cert-manager](https://cert-manager.io): manage Certificates,
CertificateRequests, Issuers and ClusterIssuers, create CA issuers from self-signed CAs, and
import and export certificates. All state lives in the Kubernetes API: no database, no volume.

The specification is in [docs/requirements.md](docs/requirements.md), decisions in
[docs/adr/](docs/adr/).

## Features

- **cert-manager resources**: lists with namespace, status and text filters; detail views with
  conditions, events, related resources, the parsed X.509 chain and a YAML tab with server-side
  validated editing; forms for Certificates and SelfSigned, CA and ACME issuers (HTTP-01 Ingress or
  Gateway API, DNS-01 for Cloudflare, Route53, Azure DNS, Cloud DNS, RFC2136); renew,
  approve/deny, delete; read-only ACME Orders and Challenges.
- **CA wizard**: root or intermediate CAs, namespaced or cluster-wide. cert-manager generates
  and rotates the keys; certdeck only creates the resources.
- **Import and export**: import CAs and certificates from PEM (optionally creating a CA issuer
  in the same step); export as PEM files or ZIP bundle. Private keys are never shown and need
  explicit confirmation; CA keys need the typed CA name. PKCS#12 follows in a later release
  (ADR-0001).
- **Dashboard**: counts, certificates expiring soon (including imported ones) and problems.
- **Users**: local users and optional OpenID Connect login, stored as CRDs. Everyone who is
  signed in can do everything (no roles in v1).
- **Disabled mode**: without cert-manager, certdeck shows install instructions and switches
  to normal mode as soon as cert-manager appears.

## Install

certdeck is installed with Helm from the OCI registry. The chart does **not** install
cert-manager; without it, certdeck starts in disabled mode and shows install instructions.

```bash
helm install certdeck oci://ghcr.io/alirionx/charts/certdeck \
  --namespace certdeck --create-namespace
```

The first user is `admin` with a generated password. Read it once the pod has started:

```bash
kubectl -n certdeck get secret certdeck-bootstrap-admin -o jsonpath='{.data.password}' | base64 -d
```

Without an Ingress or HTTPRoute, reach the UI with
`kubectl -n certdeck port-forward svc/certdeck 8080:80` and open http://localhost:8080. Ingress,
Gateway API HTTPRoute, OIDC and namespace-restricted RBAC are configured through Helm values, see
[`values.yaml`](deploy/helm/certdeck/values.yaml) and
[docs/configuration.md](docs/configuration.md#helm-values).

## Development

Requirements: Node.js 24+, pnpm (version from `packageManager`), Docker, kind, kubectl, Helm.

```bash
pnpm install
pnpm kind:up          # kind cluster "certdeck" with cert-manager (--bare: without)
pnpm dev              # backend on :8080 (watch) + Vite on :5173 (proxies /api)
pnpm kind:down        # delete the cluster
```

Open http://localhost:5173. Local mode uses the kind kubeconfig (`.kube/kind-certdeck`) and
runs without authentication.

```bash
pnpm lint && pnpm typecheck && pnpm test   # before every commit
pnpm test:coverage                          # backend + shared, ≥ 70 % lines
pnpm build
docker build -t certdeck:dev .
```

Configuration: [docs/configuration.md](docs/configuration.md).
