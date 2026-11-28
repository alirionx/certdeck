import { z } from 'zod';

export const SubjectAltNamesSchema = z.object({
  dns: z.array(z.string()),
  ip: z.array(z.string()),
  uri: z.array(z.string()),
  email: z.array(z.string()),
});
export type SubjectAltNames = z.infer<typeof SubjectAltNamesSchema>;

export const PublicKeyInfoSchema = z.object({
  /** RSA, ECDSA, Ed25519, … */
  algorithm: z.string(),
  /** Bits for RSA, curve size for ECDSA. */
  size: z.number().optional(),
  curve: z.string().optional(),
});

/** Parsed X.509 certificate, as detail views show it (FR-CERT-2). */
export const CertificateInfoSchema = z.object({
  subject: z.string(),
  issuer: z.string(),
  commonName: z.string().optional(),
  serialNumber: z.string(),
  notBefore: z.string(),
  notAfter: z.string(),
  sans: SubjectAltNamesSchema,
  publicKey: PublicKeyInfoSchema,
  signatureAlgorithm: z.string(),
  fingerprints: z.object({ sha1: z.string(), sha256: z.string() }),
  keyUsages: z.array(z.string()),
  extendedKeyUsages: z.array(z.string()),
  isCA: z.boolean(),
  pathLength: z.number().optional(),
  selfSigned: z.boolean(),
});
export type CertificateInfo = z.infer<typeof CertificateInfoSchema>;

/** Parsed CSR (FR-CR-2). */
export const CsrInfoSchema = z.object({
  subject: z.string(),
  sans: SubjectAltNamesSchema,
  publicKey: PublicKeyInfoSchema,
  signatureAlgorithm: z.string(),
  keyUsages: z.array(z.string()),
  extendedKeyUsages: z.array(z.string()),
  isCA: z.boolean(),
});
export type CsrInfo = z.infer<typeof CsrInfoSchema>;

/** Certificates of a TLS secret: `tls.crt` chain and `ca.crt` (FR-CERT-2). */
export const CertificateChainSchema = z.object({
  /** Leaf first, then intermediates, as stored in `tls.crt`. */
  chain: z.array(CertificateInfoSchema),
  ca: z.array(CertificateInfoSchema),
  hasPrivateKey: z.boolean(),
});
export type CertificateChain = z.infer<typeof CertificateChainSchema>;
