# 0001 — PEM-only import and export in v0.1

- Status: accepted
- Date: 2026-11-28
- Affects: §6.1, FR-IMP-1, FR-IMP-2, FR-EXP-4, §15

## Context

The specification asks for PKCS#12 import and export, with AES-256-CBC + PBKDF2-SHA256 by default
and a legacy 3DES/SHA-1 option. The common JavaScript libraries do not cover this cleanly:
`node-forge` has limited control over the PBES2 parameters and no Ed25519 support, and `pkijs`
needs a lot of hand-written ASN.1 code. Getting this right (and interoperable with OpenSSL 3,
Java and Windows) is a substantial piece of work on its own.

## Decision

v0.1 supports **PEM only**:

- Import: PEM certificate, chain and private key (PKCS#1, PKCS#8, SEC1; encrypted PEM with a
  passphrase), via file upload or paste.
- Export: PEM files (`tls.crt`, `tls.key`, `ca.crt`, `fullchain.pem`) and the ZIP bundle, which
  only contains PEM files.

PKCS#12 import and export are deferred to a later release.

## Consequences

- No PKCS#12 dependency in v0.1; private key parsing uses Node's built-in `crypto`.
- The acceptance criteria in §15 use PEM instead of PKCS#12.
