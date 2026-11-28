# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

**certdeck** is a web UI for cert-manager: it manages Certificates, CertificateRequests, Issuers and ClusterIssuers, creates CA issuers from self-signed CAs, and imports and exports certificates and CAs. It has lightweight user management (local users + optional OIDC) stored as CRDs.

**`docs/requirements.md` is the source of truth.** Read it before starting a milestone. Requirement IDs (e.g. `FR-CA-2`) should be referenced in commit messages, PR descriptions and test names where it helps. If you need to deviate from it, write a short ADR in `docs/adr/NNNN-title.md` and update `docs/requirements.md` in the same change.

Design reference: **https://github.com/alirionx/capi-navigator**. Before building UI, read that repository (theme, layout components, table and detail page patterns, CLAUDE.md conventions) and mirror its look and structure. Copy patterns, not product-specific code.

## Hard rules

1. **No database, no persistent volume.** All state lives in the Kubernetes API (cert-manager CRDs, Secrets, the app's own CRDs in `certdeck.io/v1alpha1`).
2. **cert-manager-native first.** Never generate CA or certificate keys in the app. Key generation, signing and rotation are cert-manager's job. App-side crypto is limited to parsing, import validation and export conversion.
3. **Key material never leaks.** Never log secrets, private keys, passwords, tokens or session data. Never return Secret `data` from generic endpoints. Private keys leave the backend only via explicit export endpoints (`POST`, password in body). Use pino redaction.
4. **English only** for UI text, code, comments, docs, commit messages and PR texts.
5. **Everyone can do everything** (no roles in v1). Do not add role or permission logic unless the requirements change.
6. Kubernetes calls always use the app's own identity (ServiceAccount or kubeconfig). No impersonation.
7. Validate every request body and param with Zod. Kubernetes names must be DNS-1123 compliant.
8. When cert-manager is missing, cert-manager endpoints return `503 CERT_MANAGER_NOT_INSTALLED`; auth, users and settings must keep working.

## Tech stack

- **Runtime:** Node.js 24, TypeScript (strict), ESM
- **Package manager:** pnpm workspaces (monorepo)
- **Backend:** Fastify 5, `fastify-type-provider-zod`, `@fastify/swagger` (OpenAPI 3.1 from Zod), `@fastify/static`, `@fastify/secure-session`, `@fastify/helmet`, `@fastify/rate-limit`, `@fastify/multipart`, pino
- **Kubernetes:** `@kubernetes/client-node`
- **Crypto:** `@peculiar/asn1-x509` / `@peculiar/asn1-csr` + Node `crypto` (parsing X.509/CSR; `@peculiar/x509` pulls in tsyringe/reflect-metadata), Node `crypto` (private keys; PKCS#12 deferred, ADR-0001), `archiver` or `yazl` (ZIP), `@node-rs/argon2` (password hashing)
- **OIDC:** `openid-client` (v6, Authorization Code + PKCE)
- **Frontend:** Vue 3 + Vite, Vuetify 4, Pinia, Vue Router, Monaco editor (`@guolao/vue-monaco-editor` or equivalent), light/dark theme
- **Shared:** Zod schemas and pure helpers in `packages/shared` (API types, resource builders such as the CA wizard object set)
- **Testing:** Vitest (backend, shared, frontend components), optional Playwright for local e2e
- **Packaging:** Docker (multi-stage, non-root), Helm 3 chart, GitHub Actions, ghcr.io

Check for current stable versions when adding dependencies; prefer well-maintained packages with few transitive dependencies.

## Repository layout

```
apps/
  backend/            Fastify API (src/routes, src/k8s, src/crypto, src/auth, src/config)
  frontend/           Vue 3 SPA (src/views, src/components, src/stores, src/plugins/vuetify.ts)
packages/
  shared/             Zod schemas, API types, resource builders (no I/O)
deploy/
  helm/certdeck/  Helm chart (crds/, templates/, values.yaml, values.schema.json)
  crds/               Source CRD YAML (copied/generated into the chart)
docs/
  adr/                Architecture decision records
  requirements.md     Specification (source of truth)
  configuration.md    Env vars and Helm values
scripts/              kind-up.sh, dev helpers
.github/workflows/    ci.yaml, release.yaml
Dockerfile
CLAUDE.md
```

## Commands

Keep these working and documented in `package.json` scripts:

```bash
pnpm install
pnpm dev              # backend (watch) + frontend (Vite, proxies /api to backend)
pnpm lint             # eslint + prettier --check
pnpm format           # prettier --write
pnpm typecheck        # tsc / vue-tsc across workspaces
pnpm test             # vitest run
pnpm test:coverage
pnpm build            # build shared, backend, frontend
docker build -t certdeck:dev .
helm lint deploy/helm/certdeck
helm template t deploy/helm/certdeck --set ingress.enabled=true --set httpRoute.enabled=true
./scripts/kind-up.sh  # kind cluster + cert-manager for manual testing
```

Local mode (no auth) uses the current kubeconfig context. Use a kind cluster, never a production context, for development.

## Coding conventions

- TypeScript strict, no `any` without a comment explaining why. Prefer `unknown` + Zod parsing at boundaries.
- Small modules: one route plugin per resource type in the backend; one view per list/detail page in the frontend.
- Shared API contracts live in `packages/shared`; the frontend imports types from there, never re-declares them.
- Kubernetes access goes through a thin wrapper in `apps/backend/src/k8s` (typed helpers for cert-manager resources, error mapping to `{ code, message, details? }`). Route handlers do not call the raw client directly.
- Builders for cert-manager objects (Certificate, CA wizard set, ACME issuer) are pure functions in `packages/shared` with unit tests. The wizard review step shows exactly what these builders produce.
- Frontend: Composition API with `<script setup lang="ts">`; Pinia stores per domain; API calls through one fetch client that sets `X-Requested-With: certdeck` and handles 401 (redirect to login) and 503 (disabled mode).
- Lists use polling (10 s default, paused when the tab is hidden). No SSE/WebSockets in v1.
- Comments explain *why*, not *what*. Public functions in `shared` and `crypto` get TSDoc.
- Formatting: Prettier defaults (single quotes, semicolons, width 100). ESLint flat config.

## Testing expectations

- Every crypto function (parse, key match, PKCS#12 in/out, ZIP export) has unit tests with fixtures in `apps/backend/test/fixtures/` (generate fixtures with openssl; commit only test keys clearly marked as such).
- Every resource builder in `shared` has snapshot or structural tests.
- Route tests use `fastify.inject` with a mocked k8s wrapper.
- Auth: tests for login, rate limit, session expiry, disabled user, OIDC callback (mocked issuer), bootstrap user creation.
- Coverage threshold ≥ 70 % lines for `apps/backend` and `packages/shared`.
- Run `pnpm lint && pnpm typecheck && pnpm test` before declaring a task done.

## Git and releases

- Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`, `ci:`).
- Work milestone by milestone (see `docs/requirements.md` §14); keep PRs focused.
- Version is kept in sync in `package.json`, `deploy/helm/certdeck/Chart.yaml` (`version` and `appVersion`). The release workflow fails if they differ from the tag.
- Pin GitHub Actions to commit SHAs; use minimal `permissions` blocks.

## Definition of done (per feature)

- Implements the referenced requirement IDs and their acceptance behaviour.
- Lint, typecheck and tests pass; new logic has tests.
- Works in light and dark theme; no console errors.
- Docs updated (`docs/configuration.md`, README, Helm `values.yaml` comments) when config or behaviour changes.
- No secrets or key material in logs, API responses or the repository.
