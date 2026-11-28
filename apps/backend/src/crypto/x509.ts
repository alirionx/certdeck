import { createHash, createPublicKey } from 'node:crypto';
import { AsnConvert } from '@peculiar/asn1-schema';
import {
  BasicConstraints,
  Certificate,
  ExtendedKeyUsage,
  Extension,
  Extensions,
  KeyUsage,
  Name,
  SubjectAlternativeName,
  SubjectPublicKeyInfo,
  id_ce_basicConstraints,
  id_ce_extKeyUsage,
  id_ce_keyUsage,
  id_ce_subjectAltName,
} from '@peculiar/asn1-x509';
import { CertificationRequest } from '@peculiar/asn1-csr';
import type { CertificateInfo, CsrInfo, SubjectAltNames } from '@certdeck/shared';
import { parsePemBlocks } from './pem.js';

const ATTRIBUTE_NAMES: Record<string, string> = {
  '2.5.4.3': 'CN',
  '2.5.4.5': 'serialNumber',
  '2.5.4.6': 'C',
  '2.5.4.7': 'L',
  '2.5.4.8': 'ST',
  '2.5.4.9': 'street',
  '2.5.4.10': 'O',
  '2.5.4.11': 'OU',
  '2.5.4.17': 'postalCode',
  '0.9.2342.19200300.100.1.25': 'DC',
  '0.9.2342.19200300.100.1.1': 'UID',
  '1.2.840.113549.1.9.1': 'emailAddress',
};

const SIGNATURE_ALGORITHMS: Record<string, string> = {
  '1.2.840.113549.1.1.5': 'SHA1-RSA',
  '1.2.840.113549.1.1.10': 'RSASSA-PSS',
  '1.2.840.113549.1.1.11': 'SHA256-RSA',
  '1.2.840.113549.1.1.12': 'SHA384-RSA',
  '1.2.840.113549.1.1.13': 'SHA512-RSA',
  '1.2.840.10045.4.1': 'ECDSA-SHA1',
  '1.2.840.10045.4.3.2': 'ECDSA-SHA256',
  '1.2.840.10045.4.3.3': 'ECDSA-SHA384',
  '1.2.840.10045.4.3.4': 'ECDSA-SHA512',
  '1.3.101.112': 'Ed25519',
  '1.3.101.113': 'Ed448',
};

const EXTENDED_KEY_USAGES: Record<string, string> = {
  '1.3.6.1.5.5.7.3.1': 'server auth',
  '1.3.6.1.5.5.7.3.2': 'client auth',
  '1.3.6.1.5.5.7.3.3': 'code signing',
  '1.3.6.1.5.5.7.3.4': 'email protection',
  '1.3.6.1.5.5.7.3.8': 'timestamping',
  '1.3.6.1.5.5.7.3.9': 'ocsp signing',
  '2.5.29.37.0': 'any',
};

/** cert-manager's spelling of key usages, so detail views match the Certificate spec. */
const KEY_USAGE_NAMES: Record<string, string> = {
  digitalSignature: 'digital signature',
  nonRepudiation: 'content commitment',
  keyEncipherment: 'key encipherment',
  dataEncipherment: 'data encipherment',
  keyAgreement: 'key agreement',
  keyCertSign: 'cert sign',
  cRLSign: 'crl sign',
  crlSign: 'crl sign',
  encipherOnly: 'encipher only',
  decipherOnly: 'decipher only',
};

const CURVES: Record<string, { name: string; size: number }> = {
  prime256v1: { name: 'P-256', size: 256 },
  secp384r1: { name: 'P-384', size: 384 },
  secp521r1: { name: 'P-521', size: 521 },
};

/** RFC 4514-style distinguished name, most specific attribute first (like openssl/Go). */
export function formatName(name: Name): string {
  return [...name]
    .reverse()
    .map((rdn) =>
      [...rdn]
        .map((atv) => {
          const key = ATTRIBUTE_NAMES[atv.type] ?? atv.type;
          const value = atv.value.toString().replace(/([,+"\\<>;])/g, '\\$1');
          return `${key}=${value}`;
        })
        .join('+'),
    )
    .join(', ');
}

function commonName(name: Name): string | undefined {
  for (const rdn of name)
    for (const atv of rdn) if (atv.type === '2.5.4.3') return atv.value.toString();
  return undefined;
}

function sans(exts: Extension[]): SubjectAltNames {
  const out: SubjectAltNames = { dns: [], ip: [], uri: [], email: [] };
  const ext = exts.find((e) => e.extnID === id_ce_subjectAltName);
  if (!ext) return out;
  for (const gn of AsnConvert.parse(ext.extnValue, SubjectAlternativeName)) {
    if (gn.dNSName) out.dns.push(gn.dNSName);
    else if (gn.iPAddress) out.ip.push(gn.iPAddress);
    else if (gn.uniformResourceIdentifier) out.uri.push(gn.uniformResourceIdentifier);
    else if (gn.rfc822Name) out.email.push(gn.rfc822Name);
  }
  return out;
}

function keyUsages(exts: Extension[]): string[] {
  const ext = exts.find((e) => e.extnID === id_ce_keyUsage);
  if (!ext) return [];
  const order = Object.values(KEY_USAGE_NAMES);
  // Canonical bit order (RFC 5280), independent of how the library lists the flags.
  return [
    ...new Set(
      AsnConvert.parse(ext.extnValue, KeyUsage)
        .toJSON()
        .map((u) => KEY_USAGE_NAMES[u] ?? u),
    ),
  ].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

function extendedKeyUsages(exts: Extension[]): string[] {
  const ext = exts.find((e) => e.extnID === id_ce_extKeyUsage);
  if (!ext) return [];
  return [...AsnConvert.parse(ext.extnValue, ExtendedKeyUsage)].map(
    (oid) => EXTENDED_KEY_USAGES[oid] ?? oid,
  );
}

function basicConstraints(exts: Extension[]): { isCA: boolean; pathLength?: number } {
  const ext = exts.find((e) => e.extnID === id_ce_basicConstraints);
  if (!ext) return { isCA: false };
  const bc = AsnConvert.parse(ext.extnValue, BasicConstraints);
  return {
    isCA: bc.cA,
    ...(bc.cA && bc.pathLenConstraint !== undefined ? { pathLength: bc.pathLenConstraint } : {}),
  };
}

/** Algorithm and size of a public key (FR-CERT-2), via Node's key parser. */
export function publicKeyInfo(spki: SubjectPublicKeyInfo): CertificateInfo['publicKey'] {
  try {
    const key = createPublicKey({
      key: Buffer.from(AsnConvert.serialize(spki)),
      format: 'der',
      type: 'spki',
    });
    const d = key.asymmetricKeyDetails ?? {};
    switch (key.asymmetricKeyType) {
      case 'rsa':
      case 'rsa-pss':
        return { algorithm: 'RSA', ...(d.modulusLength ? { size: d.modulusLength } : {}) };
      case 'ec': {
        const c = CURVES[d.namedCurve ?? ''];
        return c
          ? { algorithm: 'ECDSA', size: c.size, curve: c.name }
          : { algorithm: 'ECDSA', ...(d.namedCurve ? { curve: d.namedCurve } : {}) };
      }
      case 'ed25519':
        return { algorithm: 'Ed25519', size: 256 };
      case 'ed448':
        return { algorithm: 'Ed448', size: 456 };
      default:
        return { algorithm: key.asymmetricKeyType ?? 'unknown' };
    }
  } catch {
    return { algorithm: spki.algorithm.algorithm };
  }
}

const fingerprint = (der: Buffer, alg: 'sha1' | 'sha256') =>
  createHash(alg)
    .update(der)
    .digest('hex')
    .toUpperCase()
    .replace(/(..)(?!$)/g, '$1:');

/** Parses one DER certificate (FR-CERT-2). Throws on malformed input. */
export function parseCertificateDer(der: Buffer): CertificateInfo {
  const cert = AsnConvert.parse(der, Certificate);
  const tbs = cert.tbsCertificate;
  const exts = [...(tbs.extensions ?? [])];
  const subject = formatName(tbs.subject);
  const issuer = formatName(tbs.issuer);
  const cn = commonName(tbs.subject);
  return {
    subject,
    issuer,
    ...(cn ? { commonName: cn } : {}),
    serialNumber: Buffer.from(tbs.serialNumber).toString('hex').toUpperCase(),
    notBefore: tbs.validity.notBefore.getTime().toISOString(),
    notAfter: tbs.validity.notAfter.getTime().toISOString(),
    sans: sans(exts),
    publicKey: publicKeyInfo(tbs.subjectPublicKeyInfo),
    signatureAlgorithm:
      SIGNATURE_ALGORITHMS[cert.signatureAlgorithm.algorithm] ?? cert.signatureAlgorithm.algorithm,
    fingerprints: { sha1: fingerprint(der, 'sha1'), sha256: fingerprint(der, 'sha256') },
    keyUsages: keyUsages(exts),
    extendedKeyUsages: extendedKeyUsages(exts),
    ...basicConstraints(exts),
    selfSigned: subject === issuer,
  };
}

/** Parses every CERTIFICATE block of a PEM bundle, in order. */
export function parseCertificates(pem: string): CertificateInfo[] {
  return parsePemBlocks(pem)
    .filter((b) => b.label === 'CERTIFICATE')
    .map((b) => parseCertificateDer(b.der));
}

/** Parses a PEM or DER CSR (FR-CR-2). */
export function parseCsr(input: string | Buffer): CsrInfo {
  const der =
    typeof input === 'string'
      ? parsePemBlocks(input).find((b) => /CERTIFICATE REQUEST/.test(b.label))?.der
      : input;
  if (!der) throw new Error('No CERTIFICATE REQUEST block found');
  const csr = AsnConvert.parse(der, CertificationRequest);
  const info = csr.certificationRequestInfo;
  // PKCS#9 extensionRequest carries the requested extensions.
  const extAttr = info.attributes.find((a) => a.type === '1.2.840.113549.1.9.14');
  const exts: Extension[] = extAttr?.values[0]
    ? [...AsnConvert.parse(extAttr.values[0], Extensions)]
    : [];
  return {
    subject: formatName(info.subject),
    sans: sans(exts),
    publicKey: publicKeyInfo(info.subjectPKInfo),
    signatureAlgorithm:
      SIGNATURE_ALGORITHMS[csr.signatureAlgorithm.algorithm] ?? csr.signatureAlgorithm.algorithm,
    keyUsages: keyUsages(exts),
    extendedKeyUsages: extendedKeyUsages(exts),
    isCA: basicConstraints(exts).isCA,
  };
}
