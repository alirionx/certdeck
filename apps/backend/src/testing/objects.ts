import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** TEST-ONLY fixtures from test/fixtures (generated with openssl). */
export const fixture = (f: string) =>
  readFileSync(join(import.meta.dirname, '../../test/fixtures', f), 'utf8');
const b64 = (s: string) => Buffer.from(s).toString('base64');

const ready = (status: 'True' | 'False' | 'Unknown', reason = 'Ready', message = '') => ({
  conditions: [
    { type: 'Ready', status, reason, message, lastTransitionTime: '2026-11-01T00:00:00Z' },
  ],
});

export function certificate(
  name: string,
  ns = 'default',
  opts: {
    issuer?: { name: string; kind?: string };
    ready?: 'True' | 'False' | 'Unknown';
    notAfter?: string;
    isCA?: boolean;
    labels?: Record<string, string>;
    secretName?: string;
  } = {},
) {
  return {
    apiVersion: 'cert-manager.io/v1',
    kind: 'Certificate',
    metadata: {
      name,
      namespace: ns,
      creationTimestamp: '2026-11-01T00:00:00Z',
      ...(opts.labels ? { labels: opts.labels } : {}),
    },
    spec: {
      secretName: opts.secretName ?? `${name}-tls`,
      issuerRef: { name: opts.issuer?.name ?? 'ca', kind: opts.issuer?.kind ?? 'Issuer' },
      commonName: `${name}.example`,
      dnsNames: [`${name}.example`],
      ...(opts.isCA ? { isCA: true } : {}),
    },
    status: {
      ...ready(
        opts.ready ?? 'True',
        opts.ready === 'False' ? 'Failed' : 'Ready',
        opts.ready === 'False' ? 'issuer not ready' : '',
      ),
      notAfter: opts.notAfter ?? '2027-11-01T00:00:00Z',
      notBefore: '2026-11-01T00:00:00Z',
      renewalTime: '2027-10-01T00:00:00Z',
    },
  };
}

export function issuer(
  name: string,
  ns: string | undefined,
  spec: Record<string, unknown>,
  readyStatus: 'True' | 'False' = 'True',
) {
  return {
    apiVersion: 'cert-manager.io/v1',
    kind: ns ? 'Issuer' : 'ClusterIssuer',
    metadata: { name, ...(ns ? { namespace: ns } : {}), creationTimestamp: '2026-11-01T00:00:00Z' },
    spec,
    status: ready(
      readyStatus,
      readyStatus === 'True' ? 'KeyPairVerified' : 'ErrGetKeyPair',
      readyStatus === 'True' ? 'Signing CA verified' : 'secret not found',
    ),
  };
}

export function tlsSecret(
  name: string,
  ns: string,
  opts: {
    crt?: string;
    ca?: string;
    key?: boolean;
    labels?: Record<string, string>;
    annotations?: Record<string, string>;
  } = {},
) {
  return {
    apiVersion: 'v1',
    kind: 'Secret',
    type: 'kubernetes.io/tls',
    metadata: { name, namespace: ns, labels: opts.labels, annotations: opts.annotations },
    data: {
      'tls.crt': b64(opts.crt ?? fixture('test-leaf.crt') + fixture('test-int-ca.crt')),
      ...(opts.key === false ? {} : { 'tls.key': b64(fixture('test-leaf.key')) }),
      ...(opts.ca !== undefined
        ? { 'ca.crt': b64(opts.ca) }
        : { 'ca.crt': b64(fixture('test-root-ca.crt')) }),
    },
  };
}

export function certificateRequest(
  name: string,
  ns: string,
  opts: {
    owner?: { name: string; uid: string };
    approved?: boolean;
    denied?: boolean;
    issued?: boolean;
  } = {},
) {
  const conditions = [];
  if (opts.approved)
    conditions.push({
      type: 'Approved',
      status: 'True',
      reason: 'cert-manager.io',
      message: 'auto',
    });
  if (opts.denied)
    conditions.push({ type: 'Denied', status: 'True', reason: 'Policy', message: 'no' });
  conditions.push({
    type: 'Ready',
    status: opts.issued ? 'True' : 'False',
    reason: opts.issued ? 'Issued' : 'Pending',
  });
  return {
    apiVersion: 'cert-manager.io/v1',
    kind: 'CertificateRequest',
    metadata: {
      name,
      namespace: ns,
      creationTimestamp: '2026-11-01T00:00:00Z',
      ...(opts.owner
        ? {
            ownerReferences: [
              {
                apiVersion: 'cert-manager.io/v1',
                kind: 'Certificate',
                name: opts.owner.name,
                uid: opts.owner.uid,
              },
            ],
          }
        : {}),
    },
    spec: {
      request: b64(fixture('test-request.csr')),
      issuerRef: { name: 'ca', kind: 'Issuer' },
      username: 'system:serviceaccount:cert-manager:cert-manager',
    },
    status: {
      conditions,
      ...(opts.issued
        ? { certificate: b64(fixture('test-leaf.crt')), ca: b64(fixture('test-root-ca.crt')) }
        : {}),
    },
  };
}
