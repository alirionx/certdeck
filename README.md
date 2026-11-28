# certdeck

A slim web UI for [cert-manager](https://cert-manager.io): manage Certificates,
CertificateRequests, Issuers and ClusterIssuers, create CA issuers from self-signed CAs, and
import and export certificates. All state lives in the Kubernetes API: no database, no volume.

> Status: under development towards v0.1.0. The specification is in
> [docs/requirements.md](docs/requirements.md), decisions in [docs/adr/](docs/adr/).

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
