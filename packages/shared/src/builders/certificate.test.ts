import { describe, expect, it } from 'vitest';
import {
  CertificateFormSchema,
  buildCertificate,
  certificateToForm,
  emptyCertificateForm,
  type CertificateForm,
} from './certificate.js';
import { prune } from './common.js';

const form = (over: Partial<CertificateForm> = {}): CertificateForm => ({
  ...emptyCertificateForm('team-a'),
  name: 'shop',
  secretName: 'shop-tls',
  issuerRef: { name: 'corp-ca', kind: 'ClusterIssuer', group: 'cert-manager.io' },
  dnsNames: ['shop.example', 'www.shop.example'],
  ...over,
});

describe('buildCertificate (FR-CERT-3)', () => {
  it('builds a minimal certificate with rotationPolicy Always', () => {
    expect(buildCertificate(form())).toMatchInlineSnapshot(`
      {
        "apiVersion": "cert-manager.io/v1",
        "kind": "Certificate",
        "metadata": {
          "name": "shop",
          "namespace": "team-a",
        },
        "spec": {
          "dnsNames": [
            "shop.example",
            "www.shop.example",
          ],
          "issuerRef": {
            "group": "cert-manager.io",
            "kind": "ClusterIssuer",
            "name": "corp-ca",
          },
          "privateKey": {
            "algorithm": "RSA",
            "encoding": "PKCS1",
            "rotationPolicy": "Always",
          },
          "secretName": "shop-tls",
        },
      }
    `);
  });

  it('maps every form field', () => {
    const c = buildCertificate(
      form({
        commonName: 'shop.example',
        ipAddresses: ['10.0.0.1'],
        uris: ['spiffe://x'],
        emailAddresses: ['a@b.c'],
        subject: { organizations: ['ACME'], countries: ['DE'] },
        duration: '2160h',
        renewBefore: '360h',
        privateKey: { algorithm: 'ECDSA', size: 384, encoding: 'PKCS8', rotationPolicy: 'Never' },
        usages: ['server auth', 'digital signature'],
        isCA: true,
        secretTemplate: { labels: { team: 'a' }, annotations: {} },
        additionalOutputFormats: ['CombinedPEM'],
        pkcs12Keystore: { enabled: true, passwordSecretRef: { name: 'p12-pass', key: 'password' } },
      }),
    );
    expect(c.spec).toMatchObject({
      commonName: 'shop.example',
      ipAddresses: ['10.0.0.1'],
      uris: ['spiffe://x'],
      emailAddresses: ['a@b.c'],
      subject: { organizations: ['ACME'], countries: ['DE'] },
      duration: '2160h',
      renewBefore: '360h',
      privateKey: { algorithm: 'ECDSA', size: 384, encoding: 'PKCS8', rotationPolicy: 'Never' },
      usages: ['server auth', 'digital signature'],
      isCA: true,
      secretTemplate: { labels: { team: 'a' } },
      additionalOutputFormats: [{ type: 'CombinedPEM' }],
      keystores: {
        pkcs12: { create: true, passwordSecretRef: { name: 'p12-pass', key: 'password' } },
      },
    });
  });

  it('drops the size for Ed25519', () => {
    const c = buildCertificate(
      form({ privateKey: { algorithm: 'Ed25519', encoding: 'PKCS8', rotationPolicy: 'Always' } }),
    );
    expect(c.spec?.privateKey).toEqual({
      algorithm: 'Ed25519',
      encoding: 'PKCS8',
      rotationPolicy: 'Always',
    });
  });

  it('validates identities, key sizes, durations and keystore password', () => {
    const issues = (f: CertificateForm) =>
      CertificateFormSchema.safeParse(f).error?.issues.map((i) => i.path.join('.')) ?? [];
    expect(issues(form({ dnsNames: [] }))).toEqual(['dnsNames']);
    expect(issues(form({ privateKey: { algorithm: 'RSA', size: 1024 } }))).toEqual([
      'privateKey.size',
    ]);
    expect(issues(form({ duration: '90 days' }))).toEqual(['duration']);
    expect(issues(form({ name: 'Bad Name' }))).toEqual(['name']);
    expect(issues(form({ pkcs12Keystore: { enabled: true } }))).toEqual([
      'pkcs12Keystore.passwordSecretRef.name',
    ]);
  });

  it('keeps unknown fields and metadata when editing (FR-CERT-4)', () => {
    const existing = buildCertificate(form({ duration: '720h' }));
    existing.metadata.resourceVersion = '42';
    existing.metadata.labels = { keep: 'me' };
    (existing.spec as Record<string, unknown>).literalSubject = 'CN=x';
    const edited = buildCertificate(form({ duration: '' }), existing);
    expect(edited.metadata).toMatchObject({ resourceVersion: '42', labels: { keep: 'me' } });
    expect(edited.spec?.literalSubject).toBe('CN=x');
    expect(edited.spec?.duration).toBeUndefined();
  });

  it('round-trips through certificateToForm', () => {
    const f = form({
      commonName: 'x',
      privateKey: { algorithm: 'ECDSA', size: 256, encoding: 'PKCS8', rotationPolicy: 'Always' },
      usages: ['client auth'],
      secretTemplate: { labels: { a: 'b' }, annotations: { c: 'd' } },
      additionalOutputFormats: ['DER'],
      pkcs12Keystore: { enabled: true, passwordSecretRef: { name: 'p', key: 'k' } },
    });
    const built = buildCertificate(f);
    expect(buildCertificate(certificateToForm(built))).toEqual(built);
  });
});

describe('prune', () => {
  it('removes empty values recursively', () => {
    expect(
      prune({ a: '', b: [], c: {}, d: { e: undefined, f: [''] }, g: 0, h: false, i: 'x' }),
    ).toEqual({
      g: 0,
      h: false,
      i: 'x',
    });
  });
});
