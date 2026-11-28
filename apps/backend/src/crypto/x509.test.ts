import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parsePemBlocks, toPem } from './pem.js';
import { parseCertificates, parseCsr } from './x509.js';

const fixture = (f: string) => readFileSync(join(__dirname, '../../test/fixtures', f), 'utf8');

describe('X.509 parsing (FR-CERT-2)', () => {
  it('parses a leaf with all SAN types, usages and key details', () => {
    const [leaf] = parseCertificates(fixture('test-leaf.crt'));
    expect(leaf).toMatchObject({
      subject: 'L=Berlin, C=DE, OU=QA, O=certdeck tests, CN=web.test.example',
      issuer: 'O=certdeck tests, CN=certdeck TEST Intermediate CA',
      commonName: 'web.test.example',
      sans: {
        dns: ['web.test.example', 'www.test.example'],
        ip: ['10.0.0.1'],
        uri: ['spiffe://test/web'],
        email: ['ops@test.example'],
      },
      publicKey: { algorithm: 'ECDSA', size: 384, curve: 'P-384' },
      signatureAlgorithm: 'ECDSA-SHA256',
      keyUsages: ['digital signature', 'key encipherment'],
      extendedKeyUsages: ['server auth', 'client auth'],
      isCA: false,
      selfSigned: false,
    });
    expect(leaf!.serialNumber).toMatch(/^[0-9A-F]+$/);
    expect(leaf!.fingerprints.sha256).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    expect(leaf!.fingerprints.sha1).toMatch(/^([0-9A-F]{2}:){19}[0-9A-F]{2}$/);
    expect(Date.parse(leaf!.notAfter)).toBeGreaterThan(Date.parse(leaf!.notBefore));
  });

  it('parses CA basic constraints and path length', () => {
    const [root] = parseCertificates(fixture('test-root-ca.crt'));
    const [int] = parseCertificates(fixture('test-int-ca.crt'));
    expect(root).toMatchObject({
      isCA: true,
      selfSigned: true,
      publicKey: { algorithm: 'RSA', size: 2048 },
      signatureAlgorithm: 'SHA256-RSA',
      keyUsages: ['cert sign', 'crl sign'],
    });
    expect(root!.pathLength).toBeUndefined();
    expect(int).toMatchObject({ isCA: true, pathLength: 0, selfSigned: false });
  });

  it('parses Ed25519 keys', () => {
    const [c] = parseCertificates(fixture('test-ed25519.crt'));
    expect(c!.publicKey).toEqual({ algorithm: 'Ed25519', size: 256 });
    expect(c!.signatureAlgorithm).toBe('Ed25519');
  });

  it('keeps the order of a chain and ignores other blocks', () => {
    const bundle = [
      fixture('test-leaf.crt'),
      fixture('test-int-ca.crt'),
      fixture('test-leaf.key'),
      fixture('test-root-ca.crt'),
    ].join('\n');
    expect(parseCertificates(bundle).map((c) => c.commonName)).toEqual([
      'web.test.example',
      'certdeck TEST Intermediate CA',
      'certdeck TEST Root CA',
    ]);
  });

  it('throws on garbage inside a certificate block', () => {
    expect(() =>
      parseCertificates('-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----'),
    ).toThrow();
  });
});

describe('CSR parsing (FR-CR-2)', () => {
  it('parses subject, SANs, key and requested usages', () => {
    expect(parseCsr(fixture('test-request.csr'))).toEqual({
      subject: 'CN=api.test.example',
      sans: { dns: ['api.test.example'], ip: ['192.168.1.10'], uri: [], email: [] },
      publicKey: { algorithm: 'RSA', size: 3072 },
      signatureAlgorithm: 'SHA256-RSA',
      keyUsages: ['digital signature', 'key encipherment'],
      extendedKeyUsages: ['server auth'],
      isCA: false,
    });
  });
  it('rejects input without a CSR', () => {
    expect(() => parseCsr(fixture('test-leaf.crt'))).toThrow(/CERTIFICATE REQUEST/);
  });
});

describe('PEM helpers', () => {
  it('round-trips DER through PEM', () => {
    const [block] = parsePemBlocks(fixture('test-leaf.crt'));
    const again = parsePemBlocks(toPem('CERTIFICATE', block!.der));
    expect(again[0]!.der.equals(block!.der)).toBe(true);
    expect(toPem('X', Buffer.alloc(100)).split('\n')[1]).toHaveLength(64);
  });
});
