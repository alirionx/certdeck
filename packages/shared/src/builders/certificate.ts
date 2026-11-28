import { z } from 'zod';
import { K8sNameSchema, NamespaceSchema } from '../names.js';
import type { KubeObject } from '../resources.js';
import {
  GoDurationSchema,
  asObject,
  asRecord,
  asString,
  asStrings,
  mergeSpec,
  prune,
} from './common.js';

/** Key usages cert-manager accepts (`spec.usages`). */
export const KEY_USAGES = [
  'signing',
  'digital signature',
  'content commitment',
  'key encipherment',
  'key agreement',
  'data encipherment',
  'cert sign',
  'crl sign',
  'encipher only',
  'decipher only',
  'any',
  'server auth',
  'client auth',
  'code signing',
  'email protection',
  's/mime',
  'ipsec end system',
  'ipsec tunnel',
  'ipsec user',
  'timestamping',
  'ocsp signing',
  'microsoft sgc',
  'netscape sgc',
] as const;

export const PrivateKeyAlgorithmSchema = z.enum(['RSA', 'ECDSA', 'Ed25519']);

/** Valid key sizes per algorithm (cert-manager validation). */
export const KEY_SIZES: Record<z.infer<typeof PrivateKeyAlgorithmSchema>, number[]> = {
  RSA: [2048, 3072, 4096],
  ECDSA: [256, 384, 521],
  Ed25519: [],
};

/** Form model of a Certificate (FR-CERT-3). Empty strings/arrays mean "not set". */
export const CertificateFormSchema = z
  .object({
    name: K8sNameSchema,
    namespace: NamespaceSchema,
    secretName: K8sNameSchema,
    issuerRef: z.object({
      name: z.string().min(1, 'Issuer is required'),
      kind: z.string().min(1),
      group: z.string().min(1),
    }),
    commonName: z.string().max(64, 'Common name: max. 64 characters').default(''),
    dnsNames: z.array(z.string().min(1)).default([]),
    ipAddresses: z.array(z.string().min(1)).default([]),
    uris: z.array(z.string().min(1)).default([]),
    emailAddresses: z.array(z.string().min(1)).default([]),
    subject: z
      .object({
        organizations: z.array(z.string()).default([]),
        organizationalUnits: z.array(z.string()).default([]),
        countries: z.array(z.string()).default([]),
        localities: z.array(z.string()).default([]),
        provinces: z.array(z.string()).default([]),
        streetAddresses: z.array(z.string()).default([]),
        postalCodes: z.array(z.string()).default([]),
        serialNumber: z.string().default(''),
      })
      .default({
        organizations: [],
        organizationalUnits: [],
        countries: [],
        localities: [],
        provinces: [],
        streetAddresses: [],
        postalCodes: [],
        serialNumber: '',
      }),
    duration: z.union([GoDurationSchema, z.literal('')]).default(''),
    renewBefore: z.union([GoDurationSchema, z.literal('')]).default(''),
    privateKey: z
      .object({
        algorithm: PrivateKeyAlgorithmSchema.default('RSA'),
        size: z.number().int().positive().optional(),
        encoding: z.enum(['PKCS1', 'PKCS8']).default('PKCS1'),
        rotationPolicy: z.enum(['Always', 'Never']).default('Always'),
      })
      .default({ algorithm: 'RSA', encoding: 'PKCS1', rotationPolicy: 'Always' }),
    usages: z.array(z.enum(KEY_USAGES)).default([]),
    isCA: z.boolean().default(false),
    secretTemplate: z
      .object({
        labels: z.record(z.string(), z.string()).default({}),
        annotations: z.record(z.string(), z.string()).default({}),
      })
      .default({ labels: {}, annotations: {} }),
    additionalOutputFormats: z.array(z.enum(['CombinedPEM', 'DER'])).default([]),
    pkcs12Keystore: z
      .object({
        enabled: z.boolean().default(false),
        passwordSecretRef: z.object({ name: z.string(), key: z.string() }).default({
          name: '',
          key: 'password',
        }),
      })
      .default({ enabled: false, passwordSecretRef: { name: '', key: 'password' } }),
  })
  .superRefine((f, ctx) => {
    if (
      !f.commonName &&
      !f.dnsNames.length &&
      !f.ipAddresses.length &&
      !f.uris.length &&
      !f.emailAddresses.length
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['dnsNames'],
        message: 'Set at least one of common name, DNS names, IP addresses, URIs or emails',
      });
    }
    const sizes = KEY_SIZES[f.privateKey.algorithm];
    if (f.privateKey.size !== undefined && !sizes.includes(f.privateKey.size)) {
      ctx.addIssue({
        code: 'custom',
        path: ['privateKey', 'size'],
        message: sizes.length
          ? `Size must be one of ${sizes.join(', ')}`
          : `${f.privateKey.algorithm} has no size`,
      });
    }
    if (f.pkcs12Keystore.enabled && !f.pkcs12Keystore.passwordSecretRef.name) {
      ctx.addIssue({
        code: 'custom',
        path: ['pkcs12Keystore', 'passwordSecretRef', 'name'],
        message: 'Password secret is required for the PKCS#12 keystore',
      });
    }
  });
export type CertificateForm = z.input<typeof CertificateFormSchema>;
export type CertificateFormParsed = z.output<typeof CertificateFormSchema>;

/** Spec keys the form owns; other keys of an existing object are kept on edit. */
export const CERTIFICATE_FORM_KEYS = [
  'secretName',
  'issuerRef',
  'commonName',
  'dnsNames',
  'ipAddresses',
  'uris',
  'emailAddresses',
  'subject',
  'duration',
  'renewBefore',
  'privateKey',
  'usages',
  'isCA',
  'secretTemplate',
  'additionalOutputFormats',
  'keystores',
] as const;

/** An empty form with sensible defaults (FR-CERT-3: rotationPolicy Always). */
export function emptyCertificateForm(namespace = 'default'): CertificateForm {
  return {
    name: '',
    namespace,
    secretName: '',
    issuerRef: { name: '', kind: 'Issuer', group: 'cert-manager.io' },
    commonName: '',
    dnsNames: [],
    ipAddresses: [],
    uris: [],
    emailAddresses: [],
    subject: {
      organizations: [],
      organizationalUnits: [],
      countries: [],
      localities: [],
      provinces: [],
      streetAddresses: [],
      postalCodes: [],
      serialNumber: '',
    },
    duration: '',
    renewBefore: '',
    privateKey: { algorithm: 'RSA', encoding: 'PKCS1', rotationPolicy: 'Always' },
    usages: [],
    isCA: false,
    secretTemplate: { labels: {}, annotations: {} },
    additionalOutputFormats: [],
    pkcs12Keystore: { enabled: false, passwordSecretRef: { name: '', key: 'password' } },
  };
}

/**
 * Builds a cert-manager Certificate from the form (FR-CERT-3). With `existing`, unmanaged spec
 * fields, labels and annotations are preserved and the resourceVersion is kept for an update.
 */
export function buildCertificate(input: CertificateForm, existing?: KubeObject): KubeObject {
  const f = CertificateFormSchema.parse(input);
  const spec = prune({
    secretName: f.secretName,
    issuerRef: { name: f.issuerRef.name, kind: f.issuerRef.kind, group: f.issuerRef.group },
    commonName: f.commonName,
    dnsNames: f.dnsNames,
    ipAddresses: f.ipAddresses,
    uris: f.uris,
    emailAddresses: f.emailAddresses,
    subject: f.subject,
    duration: f.duration,
    renewBefore: f.renewBefore,
    privateKey: {
      algorithm: f.privateKey.algorithm,
      ...(f.privateKey.algorithm !== 'Ed25519' && f.privateKey.size
        ? { size: f.privateKey.size }
        : {}),
      encoding: f.privateKey.encoding,
      rotationPolicy: f.privateKey.rotationPolicy,
    },
    usages: f.usages,
    secretTemplate: f.secretTemplate,
    additionalOutputFormats: f.additionalOutputFormats.map((type) => ({ type })),
    keystores: f.pkcs12Keystore.enabled
      ? { pkcs12: { create: true, passwordSecretRef: f.pkcs12Keystore.passwordSecretRef } }
      : undefined,
  }) as Record<string, unknown>;
  if (f.isCA) spec.isCA = true;
  return {
    apiVersion: 'cert-manager.io/v1',
    kind: 'Certificate',
    metadata: {
      ...(existing?.metadata ?? {}),
      name: f.name,
      namespace: f.namespace,
    },
    spec: mergeSpec(existing?.spec, spec, CERTIFICATE_FORM_KEYS),
  };
}

/** Reads a Certificate back into the form model for editing (FR-CERT-4). */
export function certificateToForm(o: KubeObject): CertificateForm {
  const s = asObject(o.spec);
  const subject = asObject(s.subject);
  const pk = asObject(s.privateKey);
  const ref = asObject(s.issuerRef);
  const tpl = asObject(s.secretTemplate);
  const p12 = asObject(asObject(s.keystores).pkcs12);
  const p12ref = asObject(p12.passwordSecretRef);
  const algorithm = PrivateKeyAlgorithmSchema.safeParse(pk.algorithm);
  return {
    name: o.metadata.name,
    namespace: o.metadata.namespace ?? 'default',
    secretName: asString(s.secretName),
    issuerRef: {
      name: asString(ref.name),
      kind: asString(ref.kind) || 'Issuer',
      group: asString(ref.group) || 'cert-manager.io',
    },
    commonName: asString(s.commonName),
    dnsNames: asStrings(s.dnsNames),
    ipAddresses: asStrings(s.ipAddresses),
    uris: asStrings(s.uris),
    emailAddresses: asStrings(s.emailAddresses),
    subject: {
      organizations: asStrings(subject.organizations),
      organizationalUnits: asStrings(subject.organizationalUnits),
      countries: asStrings(subject.countries),
      localities: asStrings(subject.localities),
      provinces: asStrings(subject.provinces),
      streetAddresses: asStrings(subject.streetAddresses),
      postalCodes: asStrings(subject.postalCodes),
      serialNumber: asString(subject.serialNumber),
    },
    duration: asString(s.duration),
    renewBefore: asString(s.renewBefore),
    privateKey: {
      algorithm: algorithm.success ? algorithm.data : 'RSA',
      ...(typeof pk.size === 'number' ? { size: pk.size } : {}),
      encoding: pk.encoding === 'PKCS8' ? 'PKCS8' : 'PKCS1',
      rotationPolicy: pk.rotationPolicy === 'Never' ? 'Never' : 'Always',
    },
    usages: asStrings(s.usages).filter((u): u is (typeof KEY_USAGES)[number] =>
      (KEY_USAGES as readonly string[]).includes(u),
    ),
    isCA: s.isCA === true,
    secretTemplate: { labels: asRecord(tpl.labels), annotations: asRecord(tpl.annotations) },
    additionalOutputFormats: (Array.isArray(s.additionalOutputFormats)
      ? s.additionalOutputFormats
      : []
    )
      .map((x) => asString(asObject(x).type))
      .filter((t): t is 'CombinedPEM' | 'DER' => t === 'CombinedPEM' || t === 'DER'),
    pkcs12Keystore: {
      enabled: p12.create === true,
      passwordSecretRef: { name: asString(p12ref.name), key: asString(p12ref.key) || 'password' },
    },
  };
}
