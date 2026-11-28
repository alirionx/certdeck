import { X509Certificate } from 'node:crypto';
import type { CertificateInfo, ImportWarning } from '@certdeck/shared';
import { ErrorCode } from '@certdeck/shared';
import { AppError } from '../http/app-error.js';
import { exportPrivateKeyPem, keyMatchesCertificate, parsePrivateKey } from './keys.js';
import { parsePemBlocks, toPem } from './pem.js';
import { parseCertificateDer } from './x509.js';

export interface ImportInput {
  certificate: string;
  chain: string;
  privateKey: string;
  passphrase: string;
}

export interface ImportAnalysis {
  certificate: CertificateInfo;
  chain: CertificateInfo[];
  hasPrivateKey: boolean;
  keyMatches?: boolean;
  warnings: ImportWarning[];
  /** Secret data (plain PEM text), ready to be base64-encoded. Never logged or returned. */
  data: Record<string, string>;
  type: 'kubernetes.io/tls' | 'Opaque';
}

/** Certificates of a PEM text; a single DER certificate (binary upload) is accepted too. */
export function readCertificates(text: string): { pem: string; der: Buffer }[] {
  const blocks = parsePemBlocks(text).filter((b) => b.label === 'CERTIFICATE');
  return blocks.map((b) => ({ pem: toPem('CERTIFICATE', b.der), der: b.der }));
}

/**
 * Validates an import (FR-IMP-1, FR-IMP-2): parses the certificate, chain and key, checks that the
 * key matches, checks chain order and validity, and prepares the secret data:
 * `tls.crt` = certificate + intermediates, `ca.crt` = root if available, `tls.key` = PKCS#8.
 * Without a key, the certificates become a trust secret (`ca.crt` only, type Opaque).
 */
export function analyzeImport(
  input: ImportInput,
  opts: { ca: boolean; now?: number },
): ImportAnalysis {
  const now = opts.now ?? Date.now();
  const main = readCertificates(input.certificate);
  if (!main.length) throw invalid('No certificate found (expected a PEM "CERTIFICATE" block)');
  const all = [...main, ...readCertificates(input.chain)];
  let infos: CertificateInfo[];
  try {
    infos = all.map((c) => parseCertificateDer(c.der));
  } catch (err) {
    throw invalid(`A certificate cannot be parsed: ${(err as Error).message}`);
  }
  const leaf = infos[0]!;
  const warnings: ImportWarning[] = [];

  if (opts.ca && !leaf.isCA) {
    warnings.push({
      code: 'NOT_A_CA',
      message:
        'The certificate has no basicConstraints CA:TRUE. cert-manager may refuse to sign with it.',
    });
  }
  if (Date.parse(leaf.notAfter) < now) {
    warnings.push({ code: 'EXPIRED', message: `The certificate expired on ${leaf.notAfter}.` });
  } else if (Date.parse(leaf.notBefore) > now) {
    warnings.push({
      code: 'NOT_YET_VALID',
      message: `The certificate is valid from ${leaf.notBefore}.`,
    });
  }
  // Each certificate must be issued and signed by the next one (FR-IMP-1: chain order).
  for (let i = 0; i < all.length - 1; i++) {
    const child = new X509Certificate(all[i]!.pem);
    const parent = new X509Certificate(all[i + 1]!.pem);
    if (!child.checkIssued(parent) || !child.verify(parent.publicKey)) {
      warnings.push({
        code: 'CHAIN_ORDER',
        message: `Certificate ${i + 2} of the chain did not issue certificate ${i + 1}; the chain may be incomplete or out of order.`,
      });
      break;
    }
  }

  const isRoot = (i: number) => infos[i]!.selfSigned;
  const tlsCrt = all
    .filter((_, i) => i === 0 || !isRoot(i))
    .map((c) => c.pem)
    .join('');
  const rootIdx = infos.findIndex((c, i) => c.selfSigned && (i > 0 || leaf.isCA));
  const caCrt = rootIdx >= 0 ? all[rootIdx]!.pem : '';

  if (!input.privateKey.trim()) {
    if (opts.ca)
      throw invalid('A CA import needs the private key, otherwise cert-manager cannot sign');
    return {
      certificate: leaf,
      chain: infos.slice(1),
      hasPrivateKey: false,
      warnings,
      data: { 'ca.crt': all.map((c) => c.pem).join('') },
      type: 'Opaque',
    };
  }
  const key = parsePrivateKey(input.privateKey, input.passphrase || undefined);
  const keyMatches = keyMatchesCertificate(key, all[0]!.pem);
  if (!keyMatches) throw invalid('The private key does not match the certificate');
  return {
    certificate: leaf,
    chain: infos.slice(1),
    hasPrivateKey: true,
    keyMatches,
    warnings,
    data: {
      'tls.crt': tlsCrt,
      'tls.key': exportPrivateKeyPem(key),
      ...(caCrt ? { 'ca.crt': caCrt } : {}),
    },
    type: 'kubernetes.io/tls',
  };
}

function invalid(message: string): AppError {
  return new AppError(400, ErrorCode.ValidationFailed, message);
}
