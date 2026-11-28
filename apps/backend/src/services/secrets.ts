import type { SecretCertificates } from '@certdeck/shared';
import { fromBase64 } from '../crypto/pem.js';
import { parseCertificates } from '../crypto/x509.js';
import type { Kube } from '../k8s/kube.js';

/**
 * Reads the certificates of a TLS secret for detail views (FR-CERT-2). Only parsed public data is
 * returned; the private key is reported as present or not, never returned (FR-API-1).
 */
export async function readSecretCertificates(
  kube: Kube,
  namespace: string,
  name: string,
): Promise<SecretCertificates> {
  const base = { secretName: name, secretNamespace: namespace };
  if (!name) return { ...base, found: false, error: 'No secret name' };
  const secret = await kube.getSecret(namespace, name);
  if (!secret) return { ...base, found: false };
  try {
    const data = secret.data ?? {};
    return {
      ...base,
      found: true,
      certificates: {
        chain: parseCertificates(fromBase64(data['tls.crt'])),
        ca: parseCertificates(fromBase64(data['ca.crt'])),
        hasPrivateKey: !!data['tls.key'],
      },
    };
  } catch (err) {
    return {
      ...base,
      found: true,
      error: `The secret does not contain valid PEM certificates: ${(err as Error).message}`,
    };
  }
}
