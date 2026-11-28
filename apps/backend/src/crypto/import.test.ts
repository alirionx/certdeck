import { X509Certificate } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AppError } from '../http/app-error.js';
import { fixture } from '../testing/objects.js';
import { buildExport, fullChain } from './export.js';
import { analyzeImport } from './import.js';
import { exportPrivateKeyPem, keyMatchesCertificate, parsePrivateKey } from './keys.js';
import { parsePemBlocks } from './pem.js';

const leaf = fixture('test-leaf.crt');
const intCa = fixture('test-int-ca.crt');
const root = fixture('test-root-ca.crt');
const NOW = Date.parse('2026-11-28T12:00:00Z');

describe('private keys (§6.1)', () => {
  it('parses PKCS#8, SEC1, PKCS#1 and encrypted PKCS#8', () => {
    expect(parsePrivateKey(fixture('test-leaf.key')).asymmetricKeyType).toBe('ec');
    expect(parsePrivateKey(fixture('test-root-ca-pkcs1.key')).asymmetricKeyType).toBe('rsa');
    expect(parsePrivateKey(fixture('test-ed25519.key')).asymmetricKeyType).toBe('ed25519');
    expect(
      parsePrivateKey(fixture('test-leaf-encrypted.key'), 'test-passphrase').asymmetricKeyType,
    ).toBe('ec');
  });

  it('explains missing or wrong passphrases and garbage', () => {
    expect(() => parsePrivateKey(fixture('test-leaf-encrypted.key'))).toThrow(/passphrase/);
    expect(() => parsePrivateKey(fixture('test-leaf-encrypted.key'), 'wrong')).toThrow(
      /passphrase is wrong/,
    );
    expect(() => parsePrivateKey(leaf)).toThrow(/No private key/);
    expect(() =>
      parsePrivateKey('-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----'),
    ).toThrow(/cannot be parsed/);
    expect(() => parsePrivateKey(fixture('test-leaf.key') + fixture('test-root-ca.key'))).toThrow(
      /More than one/,
    );
  });

  it('matches keys to certificates and exports PKCS#8', () => {
    const k = parsePrivateKey(fixture('test-leaf.key'));
    expect(keyMatchesCertificate(k, leaf)).toBe(true);
    expect(keyMatchesCertificate(k, root)).toBe(false);
    expect(exportPrivateKeyPem(parsePrivateKey(fixture('test-root-ca-pkcs1.key')))).toMatch(
      /^-----BEGIN PRIVATE KEY-----/,
    );
  });
});

describe('analyzeImport (FR-IMP-1, FR-IMP-2)', () => {
  it('imports a leaf with chain: tls.crt = leaf + intermediate, ca.crt = root', () => {
    const a = analyzeImport(
      {
        certificate: leaf,
        chain: intCa + root,
        privateKey: fixture('test-leaf.key'),
        passphrase: '',
      },
      { ca: false, now: NOW },
    );
    expect(a.type).toBe('kubernetes.io/tls');
    expect(a.warnings).toEqual([]);
    expect(a.keyMatches).toBe(true);
    expect(parsePemBlocks(a.data['tls.crt']!)).toHaveLength(2);
    expect(new X509Certificate(a.data['ca.crt']!).subject).toContain('Root CA');
    expect(a.data['tls.key']).toMatch(/BEGIN PRIVATE KEY/);
    expect(a.chain.map((c) => c.commonName)).toEqual([
      'certdeck TEST Intermediate CA',
      'certdeck TEST Root CA',
    ]);
  });

  it('imports a self-signed root CA with itself as ca.crt', () => {
    const a = analyzeImport(
      {
        certificate: root,
        chain: '',
        privateKey: fixture('test-root-ca-pkcs1.key'),
        passphrase: '',
      },
      { ca: true, now: NOW },
    );
    expect(a.warnings).toEqual([]);
    expect(a.data['ca.crt']).toBe(a.data['tls.crt']);
  });

  it('imports an intermediate CA with an encrypted key and its root', () => {
    const a = analyzeImport(
      { certificate: intCa, chain: root, privateKey: fixture('test-int-ca.key'), passphrase: '' },
      { ca: true, now: NOW },
    );
    expect(a.certificate.isCA).toBe(true);
    expect(parsePemBlocks(a.data['tls.crt']!)).toHaveLength(1);
    expect(a.data['ca.crt']).toContain('BEGIN CERTIFICATE');
  });

  it('warns about non-CA certificates, expiry and chain order', () => {
    const notCa = analyzeImport(
      { certificate: leaf, chain: intCa, privateKey: fixture('test-leaf.key'), passphrase: '' },
      { ca: true, now: NOW },
    );
    expect(notCa.warnings.map((w) => w.code)).toEqual(['NOT_A_CA']);
    const expired = analyzeImport(
      {
        certificate: fixture('test-expired.crt'),
        chain: '',
        privateKey: fixture('test-expired.key'),
        passphrase: '',
      },
      { ca: false, now: NOW },
    );
    expect(expired.warnings.map((w) => w.code)).toEqual(['EXPIRED']);
    const wrongOrder = analyzeImport(
      {
        certificate: leaf,
        chain: root + intCa,
        privateKey: fixture('test-leaf.key'),
        passphrase: '',
      },
      { ca: false, now: NOW },
    );
    expect(wrongOrder.warnings.map((w) => w.code)).toEqual(['CHAIN_ORDER']);
    const future = analyzeImport(
      { certificate: leaf, chain: '', privateKey: fixture('test-leaf.key'), passphrase: '' },
      { ca: false, now: Date.parse('2000-01-01T00:00:00Z') },
    );
    expect(future.warnings.map((w) => w.code)).toEqual(['NOT_YET_VALID']);
  });

  it('rejects mismatching keys, missing CA keys and garbage', () => {
    const run =
      (certificate: string, privateKey: string, ca = false) =>
      () =>
        analyzeImport({ certificate, chain: '', privateKey, passphrase: '' }, { ca, now: NOW });
    expect(run(leaf, fixture('test-root-ca.key'))).toThrow(/does not match/);
    expect(run(root, '', true)).toThrow(/needs the private key/);
    expect(run('hello', '')).toThrow(/No certificate/);
    expect(run('-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----', '')).toThrow(
      AppError,
    );
  });

  it('imports certificates without a key as Opaque trust secret', () => {
    const a = analyzeImport(
      { certificate: root, chain: '', privateKey: '', passphrase: '' },
      { ca: false, now: NOW },
    );
    expect(a).toMatchObject({ type: 'Opaque', hasPrivateKey: false });
    expect(Object.keys(a.data)).toEqual(['ca.crt']);
  });
});

describe('export (FR-EXP-1..5)', () => {
  const src = {
    namespace: 'default',
    name: 'web',
    tlsCrt: leaf + intCa,
    tlsKey: fixture('test-leaf.key'),
    caCrt: root,
  };

  it('builds full chains without duplicates', () => {
    expect(parsePemBlocks(fullChain(leaf + intCa, intCa + root))).toHaveLength(3);
  });

  it('names files <namespace>_<name>.<ext>', async () => {
    expect((await buildExport(src, 'tls.crt', false)).filename).toBe('default_web.tls.crt');
    const fc = await buildExport(src, 'fullchain.pem', false);
    expect(fc.filename).toBe('default_web.fullchain.pem');
    expect(parsePemBlocks(fc.body.toString())).toHaveLength(3);
    expect((await buildExport(src, 'tls.key', true)).body.toString()).toContain('PRIVATE KEY');
    expect((await buildExport(src, 'ca.crt', false)).body.toString()).toBe(root);
  });

  it('builds a ZIP with README and the key only when included', async () => {
    const without = await buildExport(src, 'zip', false);
    expect(without.filename).toBe('default_web.zip');
    expect(without.body.subarray(0, 2).toString()).toBe('PK');
    // File names from the ZIP central directory (signature PK\x01\x02, name length at +28, name at +46).
    const names = (b: Buffer) => {
      const out: string[] = [];
      for (
        let i = b.indexOf('PK\x01\x02', 0, 'latin1');
        i >= 0;
        i = b.indexOf('PK\x01\x02', i + 4, 'latin1')
      ) {
        out.push(b.subarray(i + 46, i + 46 + b.readUInt16LE(i + 28)).toString());
      }
      return out;
    };
    expect(names(without.body).sort()).toEqual([
      'README.txt',
      'ca.crt',
      'fullchain.pem',
      'tls.crt',
    ]);
    const withKey = await buildExport(src, 'zip', true);
    expect(names(withKey.body)).toContain('tls.key');
  });
});
