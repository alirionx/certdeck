import { z } from 'zod';

/** API coordinates of every resource type the app manages or shows (§2.1). */
export interface ResourceDef {
  group: string;
  version: string;
  plural: string;
  kind: string;
  namespaced: boolean;
}

export const RESOURCES = {
  certificates: {
    group: 'cert-manager.io',
    version: 'v1',
    plural: 'certificates',
    kind: 'Certificate',
    namespaced: true,
  },
  certificaterequests: {
    group: 'cert-manager.io',
    version: 'v1',
    plural: 'certificaterequests',
    kind: 'CertificateRequest',
    namespaced: true,
  },
  issuers: {
    group: 'cert-manager.io',
    version: 'v1',
    plural: 'issuers',
    kind: 'Issuer',
    namespaced: true,
  },
  clusterissuers: {
    group: 'cert-manager.io',
    version: 'v1',
    plural: 'clusterissuers',
    kind: 'ClusterIssuer',
    namespaced: false,
  },
  orders: {
    group: 'acme.cert-manager.io',
    version: 'v1',
    plural: 'orders',
    kind: 'Order',
    namespaced: true,
  },
  challenges: {
    group: 'acme.cert-manager.io',
    version: 'v1',
    plural: 'challenges',
    kind: 'Challenge',
    namespaced: true,
  },
  // The app's own CRDs (§7.1), in the release namespace.
  users: {
    group: 'certdeck.io',
    version: 'v1alpha1',
    plural: 'users',
    kind: 'User',
    namespaced: true,
  },
  oidcproviders: {
    group: 'certdeck.io',
    version: 'v1alpha1',
    plural: 'oidcproviders',
    kind: 'OIDCProvider',
    namespaced: true,
  },
} as const satisfies Record<string, ResourceDef>;

export type ResourceType = keyof typeof RESOURCES;

/** Resource types FR-CM-1 requires; missing ones put the app into disabled mode. */
export const REQUIRED_CERT_MANAGER_RESOURCES: ResourceType[] = [
  'certificates',
  'certificaterequests',
  'issuers',
  'clusterissuers',
  'orders',
  'challenges',
];

/** Kinds that "Create from YAML" and "Edit YAML" accept (FR-GEN-3, FR-GEN-4, FR-CR-4). */
export const YAML_KINDS: ResourceType[] = [
  'certificates',
  'certificaterequests',
  'issuers',
  'clusterissuers',
];

export function resourceByKind(apiVersion: string, kind: string): ResourceType | undefined {
  return (Object.keys(RESOURCES) as ResourceType[]).find((t) => {
    const r = RESOURCES[t];
    return r.kind === kind && `${r.group}/${r.version}` === apiVersion;
  });
}

/** A Kubernetes condition as cert-manager reports it. */
export const ConditionSchema = z.object({
  type: z.string(),
  status: z.string(),
  reason: z.string().optional(),
  message: z.string().optional(),
  lastTransitionTime: z.string().optional(),
  observedGeneration: z.number().optional(),
});
export type Condition = z.infer<typeof ConditionSchema>;

/** Object metadata shown in lists and detail views (FR-GEN-2). */
export const MetadataSchema = z.object({
  name: z.string(),
  namespace: z.string().optional(),
  uid: z.string().optional(),
  resourceVersion: z.string().optional(),
  generation: z.number().optional(),
  creationTimestamp: z.string().optional(),
  deletionTimestamp: z.string().optional(),
  labels: z.record(z.string(), z.string()).optional(),
  annotations: z.record(z.string(), z.string()).optional(),
  ownerReferences: z
    .array(
      z.looseObject({
        apiVersion: z.string(),
        kind: z.string(),
        name: z.string(),
        uid: z.string(),
      }),
    )
    .optional(),
});
export type Metadata = z.infer<typeof MetadataSchema>;

/** Any Kubernetes object; spec and status stay untyped and are summarised separately. */
export const KubeObjectSchema = z.looseObject({
  apiVersion: z.string(),
  kind: z.string(),
  metadata: z.looseObject(MetadataSchema.shape),
  spec: z.record(z.string(), z.unknown()).optional(),
  status: z.record(z.string(), z.unknown()).optional(),
});
export type KubeObject = z.infer<typeof KubeObjectSchema>;

/** Ready / Not ready / Unknown, as the status filter and chips use it (FR-GEN-1, FR-UI-5). */
export const ReadinessSchema = z.enum(['Ready', 'NotReady', 'Unknown']);
export type Readiness = z.infer<typeof ReadinessSchema>;

/** Reads the Ready condition. */
export function readiness(conditions: Condition[] | undefined): {
  ready: Readiness;
  reason?: string;
  message?: string;
} {
  const c = conditions?.find((x) => x.type === 'Ready');
  if (!c) return { ready: 'Unknown' };
  const ready: Readiness =
    c.status === 'True' ? 'Ready' : c.status === 'False' ? 'NotReady' : 'Unknown';
  return {
    ready,
    ...(c.reason ? { reason: c.reason } : {}),
    ...(c.message ? { message: c.message } : {}),
  };
}

/** Kubernetes event related to an object (FR-GEN-2). */
export const KubeEventSchema = z.object({
  type: z.string(),
  reason: z.string(),
  message: z.string(),
  count: z.number(),
  firstTimestamp: z.string().optional(),
  lastTimestamp: z.string().optional(),
  source: z.string().optional(),
});
export type KubeEvent = z.infer<typeof KubeEventSchema>;

export const NamespaceListSchema = z.object({ namespaces: z.array(z.string()) });
