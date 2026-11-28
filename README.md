# certdeck

A slim web UI for [cert-manager](https://cert-manager.io): manage Certificates,
CertificateRequests, Issuers and ClusterIssuers, create CA issuers from self-signed CAs, and
import and export certificates. All state lives in the Kubernetes API: no database, no volume.

> Status: under development towards v0.1.0. The specification is in
> [docs/requirements.md](docs/requirements.md), decisions in [docs/adr/](docs/adr/).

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
