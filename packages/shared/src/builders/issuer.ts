import { z } from 'zod';
import { K8sNameSchema, NamespaceSchema } from '../names.js';
import type { KubeObject } from '../resources.js';
import { SecretKeyRefSchema, mergeSpec, prune } from './common.js';

/** FR-ISS-3: ACME server presets. */
export const ACME_SERVERS = {
  'letsencrypt-production': 'https://acme-v02.api.letsencrypt.org/directory',
  'letsencrypt-staging': 'https://acme-staging-v02.api.letsencrypt.org/directory',
} as const;

const SelectorSchema = z
  .object({
    dnsZones: z.array(z.string()).default([]),
    dnsNames: z.array(z.string()).default([]),
  })
  .default({ dnsZones: [], dnsNames: [] });

const ParentRefSchema = z.object({
  name: z.string().min(1, 'Gateway name is required'),
  namespace: z.string().default(''),
  sectionName: z.string().default(''),
});

/** One ACME solver as the form edits it (FR-ISS-3). */
export const SolverFormSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('http01-ingress'),
    ingressClassName: z.string().default(''),
    selector: SelectorSchema,
  }),
  z.object({
    type: z.literal('http01-gateway'),
    parentRefs: z.array(ParentRefSchema).min(1, 'At least one parent reference'),
    selector: SelectorSchema,
  }),
  z.object({
    type: z.literal('dns01-cloudflare'),
    email: z.string().default(''),
    apiTokenSecretRef: SecretKeyRefSchema,
    selector: SelectorSchema,
  }),
  z.object({
    type: z.literal('dns01-route53'),
    region: z.string().default(''),
    hostedZoneID: z.string().default(''),
    role: z.string().default(''),
    accessKeyIDSecretRef: z.object({ name: z.string(), key: z.string() }).optional(),
    secretAccessKeySecretRef: z.object({ name: z.string(), key: z.string() }).optional(),
    selector: SelectorSchema,
  }),
  z.object({
    type: z.literal('dns01-azuredns'),
    subscriptionID: z.string().min(1, 'Subscription ID is required'),
    resourceGroupName: z.string().min(1, 'Resource group is required'),
    hostedZoneName: z.string().default(''),
    environment: z.string().default(''),
    managedIdentityClientID: z.string().default(''),
    clientID: z.string().default(''),
    tenantID: z.string().default(''),
    clientSecretSecretRef: z.object({ name: z.string(), key: z.string() }).optional(),
    selector: SelectorSchema,
  }),
  z.object({
    type: z.literal('dns01-clouddns'),
    project: z.string().min(1, 'Project is required'),
    serviceAccountSecretRef: z.object({ name: z.string(), key: z.string() }).optional(),
    selector: SelectorSchema,
  }),
  z.object({
    type: z.literal('dns01-rfc2136'),
    nameserver: z.string().min(1, 'Nameserver is required'),
    tsigKeyName: z.string().default(''),
    tsigAlgorithm: z.string().default(''),
    tsigSecretSecretRef: z.object({ name: z.string(), key: z.string() }).optional(),
    selector: SelectorSchema,
  }),
  z.object({
    /** Webhook / other: the solver object as parsed YAML. */
    type: z.literal('other'),
    solver: z.record(z.string(), z.unknown()),
  }),
]);
export type SolverForm = z.input<typeof SolverFormSchema>;
export type SolverType = SolverForm['type'];

export const IssuerFormSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('SelfSigned'),
    kind: z.enum(['Issuer', 'ClusterIssuer']),
    name: K8sNameSchema,
    namespace: z.union([NamespaceSchema, z.literal('')]).default(''),
  }),
  z.object({
    type: z.literal('CA'),
    kind: z.enum(['Issuer', 'ClusterIssuer']),
    name: K8sNameSchema,
    namespace: z.union([NamespaceSchema, z.literal('')]).default(''),
    secretName: K8sNameSchema,
  }),
  z.object({
    type: z.literal('ACME'),
    kind: z.enum(['Issuer', 'ClusterIssuer']),
    name: K8sNameSchema,
    namespace: z.union([NamespaceSchema, z.literal('')]).default(''),
    server: z.url('ACME server must be a URL'),
    email: z.union([z.email('Invalid email address'), z.literal('')]).default(''),
    privateKeySecretName: K8sNameSchema,
    solvers: z.array(SolverFormSchema).min(1, 'At least one solver is required'),
  }),
]);
export type IssuerForm = z.input<typeof IssuerFormSchema>;

const ref = (r?: { name: string; key: string }) =>
  r && r.name ? { name: r.name, key: r.key } : undefined;

/** cert-manager solver object from the form (FR-ISS-3). */
export function buildSolver(input: SolverForm): Record<string, unknown> {
  const s = SolverFormSchema.parse(input);
  if (s.type === 'other') return s.solver;
  const selector = prune(s.selector);
  let solver: Record<string, unknown>;
  switch (s.type) {
    case 'http01-ingress':
      solver = { http01: { ingress: prune({ ingressClassName: s.ingressClassName }) } };
      break;
    case 'http01-gateway':
      solver = {
        http01: {
          gatewayHTTPRoute: {
            parentRefs: s.parentRefs.map((p) => prune({ ...p, kind: 'Gateway' })),
          },
        },
      };
      break;
    case 'dns01-cloudflare':
      solver = {
        dns01: { cloudflare: prune({ email: s.email, apiTokenSecretRef: s.apiTokenSecretRef }) },
      };
      break;
    case 'dns01-route53':
      solver = {
        dns01: {
          route53: prune({
            region: s.region,
            hostedZoneID: s.hostedZoneID,
            role: s.role,
            accessKeyIDSecretRef: ref(s.accessKeyIDSecretRef),
            secretAccessKeySecretRef: ref(s.secretAccessKeySecretRef),
          }),
        },
      };
      break;
    case 'dns01-azuredns':
      solver = {
        dns01: {
          azureDNS: prune({
            subscriptionID: s.subscriptionID,
            resourceGroupName: s.resourceGroupName,
            hostedZoneName: s.hostedZoneName,
            environment: s.environment,
            clientID: s.clientID,
            tenantID: s.tenantID,
            clientSecretSecretRef: ref(s.clientSecretSecretRef),
            managedIdentity: s.managedIdentityClientID
              ? { clientID: s.managedIdentityClientID }
              : undefined,
          }),
        },
      };
      break;
    case 'dns01-clouddns':
      solver = {
        dns01: {
          cloudDNS: prune({
            project: s.project,
            serviceAccountSecretRef: ref(s.serviceAccountSecretRef),
          }),
        },
      };
      break;
    case 'dns01-rfc2136':
      solver = {
        dns01: {
          rfc2136: prune({
            nameserver: s.nameserver,
            tsigKeyName: s.tsigKeyName,
            tsigAlgorithm: s.tsigAlgorithm,
            tsigSecretSecretRef: ref(s.tsigSecretSecretRef),
          }),
        },
      };
      break;
  }
  return Object.keys(selector).length ? { selector, ...solver } : solver;
}

const ISSUER_TYPE_KEYS = ['selfSigned', 'ca', 'acme', 'vault', 'venafi'] as const;

/** Builds an Issuer or ClusterIssuer from the form (FR-ISS-3). */
export function buildIssuer(input: IssuerForm, existing?: KubeObject): KubeObject {
  const f = IssuerFormSchema.parse(input);
  if (f.kind === 'Issuer' && !f.namespace) throw new Error('An Issuer needs a namespace');
  let spec: Record<string, unknown>;
  switch (f.type) {
    case 'SelfSigned':
      spec = { selfSigned: {} };
      break;
    case 'CA':
      spec = { ca: { secretName: f.secretName } };
      break;
    case 'ACME':
      spec = {
        acme: prune({
          server: f.server,
          email: f.email,
          privateKeySecretRef: { name: f.privateKeySecretName },
          solvers: f.solvers.map(buildSolver),
        }),
      };
      break;
  }
  return {
    apiVersion: 'cert-manager.io/v1',
    kind: f.kind,
    metadata: {
      ...(existing?.metadata ?? {}),
      name: f.name,
      ...(f.kind === 'Issuer' ? { namespace: f.namespace } : {}),
    },
    spec: mergeSpec(existing?.spec, spec, ISSUER_TYPE_KEYS),
  };
}

/** Starter templates for issuer types without a form (FR-ISS-4). */
export function issuerTemplate(
  type: 'Vault' | 'Venafi' | 'External',
  kind: 'Issuer' | 'ClusterIssuer',
  namespace = 'default',
): string {
  const meta =
    kind === 'Issuer' ? `  name: my-issuer\n  namespace: ${namespace}` : '  name: my-issuer';
  const header = `apiVersion: cert-manager.io/v1\nkind: ${kind}\nmetadata:\n${meta}\n`;
  switch (type) {
    case 'Vault':
      return `${header}spec:\n  vault:\n    server: https://vault.example.com\n    path: pki/sign/example-dot-com\n    auth:\n      kubernetes:\n        role: cert-manager\n        mountPath: /v1/auth/kubernetes\n        serviceAccountRef:\n          name: vault-issuer\n`;
    case 'Venafi':
      return `${header}spec:\n  venafi:\n    zone: "DevOps\\\\cert-manager"\n    cloud:\n      apiTokenSecretRef:\n        name: venafi-cloud-secret\n        key: apikey\n`;
    case 'External':
      return `# External issuers use their own API group and kind, e.g.:\napiVersion: awspca.cert-manager.io/v1beta1\nkind: AWSPCA${kind}\nmetadata:\n${meta}\nspec:\n  arn: arn:aws:acm-pca:eu-central-1:123456789012:certificate-authority/example\n  region: eu-central-1\n`;
  }
}

const keyRef = (v: unknown) => {
  const r = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return {
    name: typeof r.name === 'string' ? r.name : '',
    key: typeof r.key === 'string' ? r.key : '',
  };
};
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const o = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const strs = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

/** Reads a solver back into the form; anything the form cannot express becomes "other". */
export function solverToForm(raw: unknown): SolverForm {
  const s = o(raw);
  const sel = o(s.selector);
  const selector = { dnsZones: strs(sel.dnsZones), dnsNames: strs(sel.dnsNames) };
  const known = new Set(['selector', 'http01', 'dns01']);
  const other = (): SolverForm => ({ type: 'other', solver: s });
  if (
    Object.keys(s).some((k) => !known.has(k)) ||
    Object.keys(sel).some((k) => k !== 'dnsZones' && k !== 'dnsNames')
  ) {
    return other();
  }
  const http = o(s.http01);
  const dns = o(s.dns01);
  if (http.ingress && Object.keys(http).length === 1) {
    const ing = o(http.ingress);
    if (Object.keys(ing).every((k) => k === 'ingressClassName')) {
      return { type: 'http01-ingress', ingressClassName: str(ing.ingressClassName), selector };
    }
  }
  if (http.gatewayHTTPRoute && Object.keys(http).length === 1) {
    const gw = o(http.gatewayHTTPRoute);
    if (Object.keys(gw).every((k) => k === 'parentRefs')) {
      const parentRefs = (Array.isArray(gw.parentRefs) ? gw.parentRefs : []).map((p) => {
        const r = o(p);
        return { name: str(r.name), namespace: str(r.namespace), sectionName: str(r.sectionName) };
      });
      return { type: 'http01-gateway', parentRefs, selector };
    }
  }
  const provider = Object.keys(dns);
  if (provider.length === 1) {
    const d = o(dns[provider[0]!]);
    switch (provider[0]) {
      case 'cloudflare':
        if (d.apiTokenSecretRef) {
          return {
            type: 'dns01-cloudflare',
            email: str(d.email),
            apiTokenSecretRef: keyRef(d.apiTokenSecretRef),
            selector,
          };
        }
        break;
      case 'route53':
        return {
          type: 'dns01-route53',
          region: str(d.region),
          hostedZoneID: str(d.hostedZoneID),
          role: str(d.role),
          accessKeyIDSecretRef: keyRef(d.accessKeyIDSecretRef),
          secretAccessKeySecretRef: keyRef(d.secretAccessKeySecretRef),
          selector,
        };
      case 'azureDNS':
        return {
          type: 'dns01-azuredns',
          subscriptionID: str(d.subscriptionID),
          resourceGroupName: str(d.resourceGroupName),
          hostedZoneName: str(d.hostedZoneName),
          environment: str(d.environment),
          managedIdentityClientID: str(o(d.managedIdentity).clientID),
          clientID: str(d.clientID),
          tenantID: str(d.tenantID),
          clientSecretSecretRef: keyRef(d.clientSecretSecretRef),
          selector,
        };
      case 'cloudDNS':
        return {
          type: 'dns01-clouddns',
          project: str(d.project),
          serviceAccountSecretRef: keyRef(d.serviceAccountSecretRef),
          selector,
        };
      case 'rfc2136':
        return {
          type: 'dns01-rfc2136',
          nameserver: str(d.nameserver),
          tsigKeyName: str(d.tsigKeyName),
          tsigAlgorithm: str(d.tsigAlgorithm),
          tsigSecretSecretRef: keyRef(d.tsigSecretSecretRef),
          selector,
        };
    }
  }
  return other();
}

/** Reads an Issuer/ClusterIssuer back into the form, or undefined for types without a form. */
export function issuerToForm(obj: KubeObject): IssuerForm | undefined {
  const spec = o(obj.spec);
  const kind = obj.kind === 'ClusterIssuer' ? 'ClusterIssuer' : 'Issuer';
  const base = { kind, name: obj.metadata.name, namespace: obj.metadata.namespace ?? '' } as const;
  if (spec.selfSigned) return { type: 'SelfSigned', ...base };
  if (spec.ca) return { type: 'CA', ...base, secretName: str(o(spec.ca).secretName) };
  if (spec.acme) {
    const a = o(spec.acme);
    return {
      type: 'ACME',
      ...base,
      server: str(a.server),
      email: str(a.email),
      privateKeySecretName: str(o(a.privateKeySecretRef).name),
      solvers: (Array.isArray(a.solvers) ? a.solvers : []).map(solverToForm),
    };
  }
  return undefined;
}
