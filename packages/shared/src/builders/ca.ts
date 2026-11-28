import { z } from 'zod';
import { BOOTSTRAP_CLUSTER_ISSUER, LABELS, MANAGED_BY_VALUE } from '../constants.js';
import { K8sNameSchema, NamespaceSchema } from '../names.js';
import type { KubeObject } from '../resources.js';
import { GoDurationSchema, prune } from './common.js';

/** FR-CA-1 key options; ECDSA P-256 is the default. */
export const CA_KEY_OPTIONS = {
  'ECDSA-256': { algorithm: 'ECDSA', size: 256 },
  'ECDSA-384': { algorithm: 'ECDSA', size: 384 },
  'RSA-2048': { algorithm: 'RSA', size: 2048 },
  'RSA-3072': { algorithm: 'RSA', size: 3072 },
  'RSA-4096': { algorithm: 'RSA', size: 4096 },
  Ed25519: { algorithm: 'Ed25519' },
} as const;
export type CaKeyOption = keyof typeof CA_KEY_OPTIONS;

/** Default CA lifetimes (FR-CA-1): root 10 years, intermediate 5 years. */
export const CA_DEFAULT_DURATION = { root: '87600h', intermediate: '43800h' } as const;

export const CaWizardFormSchema = z
  .object({
    /** namespaced: Issuer in `namespace`; cluster: ClusterIssuer, CA secret in the cluster resource namespace. */
    scope: z.enum(['namespaced', 'cluster']),
    namespace: z.union([NamespaceSchema, z.literal('')]).default(''),
    type: z.enum(['root', 'intermediate']),
    /** Intermediate only: the signing CA issuer. */
    parent: z.object({ kind: z.enum(['Issuer', 'ClusterIssuer']), name: z.string() }).optional(),
    /** Name of the CA; also the issuer name and the prefix of the certificate and secret. */
    name: K8sNameSchema.refine((n) => n.length <= 52, 'Max. 52 characters (suffixes are added)'),
    commonName: z.string().min(1, 'Common name is required').max(64),
    organization: z.string().default(''),
    organizationalUnit: z.string().default(''),
    country: z
      .string()
      .default('')
      .refine((c) => c === '' || /^[A-Z]{2}$/.test(c), 'Two-letter country code, e.g. DE'),
    locality: z.string().default(''),
    key: z
      .enum(Object.keys(CA_KEY_OPTIONS) as [CaKeyOption, ...CaKeyOption[]])
      .default('ECDSA-256'),
    duration: GoDurationSchema.optional(),
    renewBefore: z.union([GoDurationSchema, z.literal('')]).default(''),
  })
  .superRefine((f, ctx) => {
    if (f.scope === 'namespaced' && !f.namespace) {
      ctx.addIssue({ code: 'custom', path: ['namespace'], message: 'Namespace is required' });
    }
    if (f.type === 'intermediate' && !f.parent?.name) {
      ctx.addIssue({ code: 'custom', path: ['parent'], message: 'Select the signing CA issuer' });
    }
    if (f.type === 'intermediate' && f.scope === 'cluster' && f.parent?.kind === 'Issuer') {
      ctx.addIssue({
        code: 'custom',
        path: ['parent'],
        message: 'A cluster-wide CA must be signed by a ClusterIssuer',
      });
    }
  });
export type CaWizardForm = z.input<typeof CaWizardFormSchema>;

export interface CaObjectSet {
  /** Objects in creation order; the shared bootstrap ClusterIssuer may already exist. */
  objects: KubeObject[];
  issuerKind: 'Issuer' | 'ClusterIssuer';
  /** Namespace of the CA Certificate and its secret. */
  certificateNamespace: string;
  certificateName: string;
  secretName: string;
}

/**
 * FR-CA-2..4: the cert-manager-native object set of the CA wizard. cert-manager generates the CA
 * key; the app only creates these resources. `clusterResourceNamespace` is where a cluster-wide
 * CA's secret must live (FR-ISS-5).
 */
export function buildCaObjects(input: CaWizardForm, clusterResourceNamespace: string): CaObjectSet {
  const f = CaWizardFormSchema.parse(input);
  const cluster = f.scope === 'cluster';
  const ns = cluster ? clusterResourceNamespace : f.namespace;
  const issuerKind = cluster ? 'ClusterIssuer' : 'Issuer';
  const labels = { [LABELS.managedBy]: MANAGED_BY_VALUE, [LABELS.ca]: f.name };
  const certificateName = `${f.name}-ca`;
  const secretName = `${f.name}-ca`;
  const objects: KubeObject[] = [];

  let signer: { name: string; kind: string; group: string };
  if (f.type === 'root') {
    if (cluster) {
      // Shared by all cluster-wide root CAs; created on first use (FR-CA-2).
      objects.push({
        apiVersion: 'cert-manager.io/v1',
        kind: 'ClusterIssuer',
        metadata: {
          name: BOOTSTRAP_CLUSTER_ISSUER,
          labels: { [LABELS.managedBy]: MANAGED_BY_VALUE },
        },
        spec: { selfSigned: {} },
      });
      signer = { name: BOOTSTRAP_CLUSTER_ISSUER, kind: 'ClusterIssuer', group: 'cert-manager.io' };
    } else {
      const bootstrap = `${f.name}-selfsigned`;
      objects.push({
        apiVersion: 'cert-manager.io/v1',
        kind: 'Issuer',
        metadata: { name: bootstrap, namespace: ns, labels },
        spec: { selfSigned: {} },
      });
      signer = { name: bootstrap, kind: 'Issuer', group: 'cert-manager.io' };
    }
  } else {
    signer = { name: f.parent!.name, kind: f.parent!.kind, group: 'cert-manager.io' };
  }

  const key = CA_KEY_OPTIONS[f.key];
  objects.push({
    apiVersion: 'cert-manager.io/v1',
    kind: 'Certificate',
    metadata: { name: certificateName, namespace: ns, labels },
    spec: prune({
      isCA: true,
      commonName: f.commonName,
      subject: {
        organizations: [f.organization],
        organizationalUnits: [f.organizationalUnit],
        countries: [f.country],
        localities: [f.locality],
      },
      secretName,
      duration: f.duration ?? CA_DEFAULT_DURATION[f.type],
      renewBefore: f.renewBefore,
      privateKey: { ...key, rotationPolicy: 'Always' },
      usages: ['cert sign', 'crl sign', 'digital signature'],
      issuerRef: signer,
      secretTemplate: { labels },
    }),
  });

  objects.push({
    apiVersion: 'cert-manager.io/v1',
    kind: issuerKind,
    metadata: { name: f.name, ...(cluster ? {} : { namespace: ns }), labels },
    spec: { ca: { secretName } },
  });

  return { objects, issuerKind, certificateNamespace: ns, certificateName, secretName };
}
