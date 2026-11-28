import { describe, expect, it } from 'vitest';
import { readiness, resourceByKind, type KubeObject } from './resources.js';
import {
  certificateRequestSummary,
  certificateSummary,
  challengeSummary,
  issuerSummary,
  issuerType,
  orderSummary,
  solverLabel,
} from './summaries.js';

const obj = (o: Partial<KubeObject> & { metadata: KubeObject['metadata'] }): KubeObject => ({
  apiVersion: 'cert-manager.io/v1',
  kind: 'Certificate',
  ...o,
});

describe('readiness (FR-GEN-1, FR-UI-5)', () => {
  it('maps the Ready condition', () => {
    expect(readiness([{ type: 'Ready', status: 'True' }]).ready).toBe('Ready');
    expect(readiness([{ type: 'Ready', status: 'False', reason: 'Failed', message: 'x' }])).toEqual(
      {
        ready: 'NotReady',
        reason: 'Failed',
        message: 'x',
      },
    );
    expect(readiness([{ type: 'Ready', status: 'Unknown' }]).ready).toBe('Unknown');
    expect(readiness(undefined).ready).toBe('Unknown');
  });
});

describe('certificateSummary (FR-CERT-1)', () => {
  it('extracts list columns', () => {
    const s = certificateSummary(
      obj({
        metadata: { name: 'web', namespace: 'default', labels: { 'certdeck.io/ca': 'corp' } },
        spec: {
          secretName: 'web-tls',
          issuerRef: { name: 'ca', kind: 'ClusterIssuer' },
          dnsNames: ['a.example', 'b.example'],
          isCA: true,
        },
        status: {
          conditions: [
            { type: 'Ready', status: 'True', reason: 'Ready' },
            { type: 'Issuing', status: 'True' },
          ],
          notAfter: '2027-01-01T00:00:00Z',
          renewalTime: '2026-12-01T00:00:00Z',
          revision: 3,
        },
      }),
    );
    expect(s).toEqual({
      name: 'web',
      namespace: 'default',
      ready: 'Ready',
      readyReason: 'Ready',
      secretName: 'web-tls',
      issuerRef: { name: 'ca', kind: 'ClusterIssuer', group: 'cert-manager.io' },
      dnsNames: ['a.example', 'b.example'],
      notAfter: '2027-01-01T00:00:00Z',
      renewalTime: '2026-12-01T00:00:00Z',
      isCA: true,
      issuing: true,
      revision: 3,
      caGroup: 'corp',
    });
  });

  it('tolerates empty objects', () => {
    const s = certificateSummary(obj({ metadata: { name: 'x' } }));
    expect(s).toMatchObject({ ready: 'Unknown', secretName: '', dnsNames: [], isCA: false });
    expect(s.issuerRef).toEqual({ name: '', kind: 'Issuer', group: 'cert-manager.io' });
  });

  it('ignores malformed conditions', () => {
    const s = certificateSummary(
      obj({ metadata: { name: 'x' }, status: { conditions: [{ nope: 1 }, 'x'] } }),
    );
    expect(s.ready).toBe('Unknown');
  });
});

describe('certificateRequestSummary (FR-CR-1)', () => {
  const cr = (conditions: unknown[]) =>
    certificateRequestSummary(
      obj({
        kind: 'CertificateRequest',
        metadata: {
          name: 'web-1',
          namespace: 'default',
          ownerReferences: [
            { apiVersion: 'cert-manager.io/v1', kind: 'Certificate', name: 'web', uid: 'u' },
          ],
        },
        spec: { issuerRef: { name: 'ca' }, username: 'alice' },
        status: { conditions },
      }),
    );
  it('derives the approval state', () => {
    expect(cr([]).approval).toBe('Pending');
    expect(cr([{ type: 'Approved', status: 'True', reason: 'r', message: 'm' }])).toMatchObject({
      approval: 'Approved',
      approvalReason: 'r',
      approvalMessage: 'm',
      certificate: 'web',
      username: 'alice',
    });
    expect(
      cr([
        { type: 'Approved', status: 'True' },
        { type: 'Denied', status: 'True', reason: 'Policy' },
      ]).approval,
    ).toBe('Denied');
  });
});

describe('issuers (FR-ISS-1)', () => {
  it.each([
    [{ selfSigned: {} }, 'SelfSigned'],
    [{ ca: { secretName: 'x' } }, 'CA'],
    [{ acme: {} }, 'ACME'],
    [{ vault: {} }, 'Vault'],
    [{ venafi: {} }, 'Venafi'],
    [{ something: {} }, 'Other'],
    [undefined, 'Other'],
  ])('%j → %s', (spec, type) => expect(issuerType(spec)).toBe(type));

  it('summarises CA and ACME issuers', () => {
    expect(
      issuerSummary(
        obj({
          kind: 'ClusterIssuer',
          metadata: { name: 'ca' },
          spec: { ca: { secretName: 'ca-key' } },
        }),
      ),
    ).toMatchObject({ kind: 'ClusterIssuer', type: 'CA', caSecretName: 'ca-key' });
    expect(
      issuerSummary(
        obj({
          kind: 'Issuer',
          metadata: { name: 'le', namespace: 'x' },
          spec: { acme: { server: 'https://acme', email: 'a@b.c' } },
        }),
      ),
    ).toMatchObject({
      kind: 'Issuer',
      type: 'ACME',
      acmeServer: 'https://acme',
      acmeEmail: 'a@b.c',
    });
  });
});

describe('ACME (FR-ACME-1)', () => {
  it('labels solvers', () => {
    expect(solverLabel({ http01: { ingress: { ingressClassName: 'nginx' } } })).toBe(
      'HTTP-01 (Ingress nginx)',
    );
    expect(solverLabel({ http01: { ingress: { class: 'traefik' } } })).toBe(
      'HTTP-01 (Ingress traefik)',
    );
    expect(solverLabel({ http01: { ingress: {} } })).toBe('HTTP-01 (Ingress)');
    expect(solverLabel({ http01: { gatewayHTTPRoute: { parentRefs: [] } } })).toBe(
      'HTTP-01 (Gateway API)',
    );
    expect(solverLabel({ dns01: { cnameStrategy: 'Follow', route53: {} } })).toBe(
      'DNS-01 (route53)',
    );
    expect(solverLabel({})).toBeUndefined();
  });

  it('summarises orders and challenges', () => {
    expect(
      orderSummary(
        obj({
          kind: 'Order',
          metadata: { name: 'o' },
          spec: { commonName: 'a.example', issuerRef: { name: 'le', kind: 'ClusterIssuer' } },
          status: { state: 'valid' },
        }),
      ),
    ).toMatchObject({ state: 'valid', dnsNames: ['a.example'] });
    expect(
      challengeSummary(
        obj({
          kind: 'Challenge',
          metadata: { name: 'c' },
          spec: { dnsName: 'a.example', type: 'DNS-01', solver: { dns01: { cloudflare: {} } } },
          status: { presented: true },
        }),
      ),
    ).toMatchObject({
      dnsName: 'a.example',
      solver: 'DNS-01 (cloudflare)',
      presented: true,
      processing: false,
    });
  });
});

describe('resourceByKind', () => {
  it('finds resource types', () => {
    expect(resourceByKind('cert-manager.io/v1', 'ClusterIssuer')).toBe('clusterissuers');
    expect(resourceByKind('acme.cert-manager.io/v1', 'Order')).toBe('orders');
    expect(resourceByKind('v1', 'Secret')).toBeUndefined();
  });
});
