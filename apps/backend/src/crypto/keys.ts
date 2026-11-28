import { X509Certificate, createPrivateKey, type KeyObject } from 'node:crypto';
import { ErrorCode } from '@certdeck/shared';
import { AppError } from '../http/app-error.js';
import { parsePemBlocks, toPem } from './pem.js';

const KEY_LABELS = /^(RSA |EC |ENCRYPTED |)PRIVATE KEY$/;

/**
 * Parses a PEM private key: PKCS#1, PKCS#8, SEC1 and encrypted PKCS#8 / legacy encrypted PEM
 * (§6.1). The key object lives only for the request; it is never logged.
 */
export function parsePrivateKey(pem: string, passphrase?: string): KeyObject {
  const blocks = parsePemBlocks(pem).filter((b) => KEY_LABELS.test(b.label));
  if (blocks.length === 0)
    throw invalid('No private key found (expected a PEM "PRIVATE KEY" block)');
  if (blocks.length > 1) throw invalid('More than one private key found');
  const block = blocks[0]!;
  const encrypted = block.label === 'ENCRYPTED PRIVATE KEY' || /Proc-Type:\s*4,ENCRYPTED/.test(pem);
  if (encrypted && !passphrase) throw invalid('The private key is encrypted; enter its passphrase');
  // Re-encode the single block so surrounding text (e.g. bag attributes) does not confuse OpenSSL;
  // legacy encrypted PEM needs its headers, so it is passed as given.
  const input =
    block.label === 'ENCRYPTED PRIVATE KEY' || !encrypted ? toPem(block.label, block.der) : pem;
  try {
    return createPrivateKey({ key: input, format: 'pem', ...(passphrase ? { passphrase } : {}) });
  } catch {
    throw invalid(
      encrypted
        ? 'The passphrase is wrong or the key is damaged'
        : 'The private key cannot be parsed',
    );
  }
}

/** True if the private key belongs to the certificate's public key (FR-IMP-1). */
export function keyMatchesCertificate(key: KeyObject, certPem: string): boolean {
  try {
    return new X509Certificate(certPem).checkPrivateKey(key);
  } catch {
    return false;
  }
}

/** Unencrypted PKCS#8 PEM, as cert-manager's CA issuer and most servers accept it. */
export function exportPrivateKeyPem(key: KeyObject): string {
  return key.export({ type: 'pkcs8', format: 'pem' }).toString();
}

function invalid(message: string): AppError {
  return new AppError(400, ErrorCode.ValidationFailed, message);
}
