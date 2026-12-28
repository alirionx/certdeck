# 0007 — Debian trixie base image

- Status: accepted
- Date: 2026-12-28
- Affects: FR-IMG-1

## Context

FR-IMG-1 named `node:24-bookworm-slim` as the runtime base. Debian 13 (trixie) is the current
stable release, and the official Node.js images publish `node:24-trixie-slim` with the same
Node.js 24 line. The product owner chose to move during the December 2026 dependency update.

## Decision

Both Dockerfile stages (build and runtime) use `node:24-trixie-slim`. Node.js stays on 24 as
required by docs/requirements.md.

## Consequences

- Newer OS packages in the image; the Debian 12 line is no longer used.
- Native modules (`@node-rs/argon2`, `sodium-native`) were checked in the trixie image; the
  compressed image size stays about 107 MB (FR-IMG-3).
- Going back is a one-line change per stage if a problem shows up.
