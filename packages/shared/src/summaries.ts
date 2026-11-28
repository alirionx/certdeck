import { z } from 'zod';
import {
  ConditionSchema,
  ReadinessSchema,
  readiness,
  type Condition,
  type KubeObject,
} from './resources.js';

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const strs = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const conditionsOf = (o: KubeObject): Condition[] => {
  const raw = o.status?.conditions;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((c) => {
    const r = ConditionSchema.safeParse(c);
    return r.success ? [r.data] : [];
  });
};
const omitUndefined = <T extends Record<string, unknown>>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export const IssuerRefSchema = z.object({
  name: z.string(),
  kind: z.string(),
  group: z.string(),
});
export type IssuerRef = z.infer<typeof IssuerRefSchema>;

function issuerRef(v: unknown): IssuerRef {
  const r = obj(v);
  return {
    name: str(r.name) ?? '',
    kind: str(r.kind) ?? 'Issuer',
    group: str(r.group) ?? 'cert-manager.io',
  };
}

const base = {
  name: z.string(),
  namespace: z.string().optional(),
  creationTimestamp: z.string().optional(),
  ready: ReadinessSchema,
  readyReason: z.string().optional(),
  readyMessage: z.string().optional(),
};

function baseOf(o: KubeObject) {
  const r = readiness(conditionsOf(o));
  return omitUndefined({
    name: o.metadata.name,
    namespace: o.metadata.namespace,
    creationTimestamp: o.metadata.creationTimestamp,
    ready: r.ready,
    readyReason: r.reason,
    readyMessage: r.message,
  });
}

// --- Certificate (FR-CERT-1) ---------------------------------------------------------------

export const CertificateSummarySchema = z.object({
  ...base,
  secretName: z.string(),
  issuerRef: IssuerRefSchema,
  commonName: z.string().optional(),
  dnsNames: z.array(z.string()),
  notBefore: z.string().optional(),
  notAfter: z.string().optional(),
  renewalTime: z.string().optional(),
  isCA: z.boolean(),
  issuing: z.boolean(),
  revision: z.number().optional(),
  /** CA group created by the wizard (FR-CA-4). */
  caGroup: z.string().optional(),
});
export type CertificateSummary = z.infer<typeof CertificateSummarySchema>;

export function certificateSummary(o: KubeObject): CertificateSummary {
  const spec = obj(o.spec);
  const status = obj(o.status);
  const issuing = conditionsOf(o).some((c) => c.type === 'Issuing' && c.status === 'True');
  return omitUndefined({
    ...baseOf(o),
    secretName: str(spec.secretName) ?? '',
    issuerRef: issuerRef(spec.issuerRef),
    commonName: str(spec.commonName),
    dnsNames: strs(spec.dnsNames),
    notBefore: str(status.notBefore),
    notAfter: str(status.notAfter),
    renewalTime: str(status.renewalTime),
    isCA: spec.isCA === true,
    issuing,
    revision: typeof status.revision === 'number' ? status.revision : undefined,
    caGroup: o.metadata.labels?.['certdeck.io/ca'],
  });
}

// --- CertificateRequest (FR-CR-1) ----------------------------------------------------------

export const ApprovalSchema = z.enum(['Approved', 'Denied', 'Pending']);
export type Approval = z.infer<typeof ApprovalSchema>;

export const CertificateRequestSummarySchema = z.object({
  ...base,
  approval: ApprovalSchema,
  approvalReason: z.string().optional(),
  approvalMessage: z.string().optional(),
  issuerRef: IssuerRefSchema,
  username: z.string().optional(),
  isCA: z.boolean(),
  /** Owning Certificate, if any. */
  certificate: z.string().optional(),
  failureTime: z.string().optional(),
});
export type CertificateRequestSummary = z.infer<typeof CertificateRequestSummarySchema>;

export function certificateRequestSummary(o: KubeObject): CertificateRequestSummary {
  const spec = obj(o.spec);
  const conds = conditionsOf(o);
  const denied = conds.find((c) => c.type === 'Denied' && c.status === 'True');
  const approved = conds.find((c) => c.type === 'Approved' && c.status === 'True');
  const a = denied ?? approved;
  const owner = o.metadata.ownerReferences?.find((r) => r.kind === 'Certificate');
  return omitUndefined({
    ...baseOf(o),
    approval: denied ? 'Denied' : approved ? 'Approved' : 'Pending',
    approvalReason: a?.reason,
    approvalMessage: a?.message,
    issuerRef: issuerRef(spec.issuerRef),
    username: str(spec.username),
    isCA: spec.isCA === true,
    certificate: owner?.name,
    failureTime: str(obj(o.status).failureTime),
  });
}

// --- Issuer / ClusterIssuer (FR-ISS-1) -----------------------------------------------------

export const IssuerTypeSchema = z.enum(['SelfSigned', 'CA', 'ACME', 'Vault', 'Venafi', 'Other']);
export type IssuerType = z.infer<typeof IssuerTypeSchema>;

export function issuerType(spec: Record<string, unknown> | undefined): IssuerType {
  const s = spec ?? {};
  if ('selfSigned' in s) return 'SelfSigned';
  if ('ca' in s) return 'CA';
  if ('acme' in s) return 'ACME';
  if ('vault' in s) return 'Vault';
  if ('venafi' in s) return 'Venafi';
  return 'Other';
}

export const IssuerSummarySchema = z.object({
  ...base,
  kind: z.enum(['Issuer', 'ClusterIssuer']),
  type: IssuerTypeSchema,
  /** CA issuers: the secret with the CA key pair. */
  caSecretName: z.string().optional(),
  acmeServer: z.string().optional(),
  acmeEmail: z.string().optional(),
  caGroup: z.string().optional(),
});
export type IssuerSummary = z.infer<typeof IssuerSummarySchema>;

export function issuerSummary(o: KubeObject): IssuerSummary {
  const spec = obj(o.spec);
  const acme = obj(spec.acme);
  return omitUndefined({
    ...baseOf(o),
    kind: o.kind === 'ClusterIssuer' ? 'ClusterIssuer' : 'Issuer',
    type: issuerType(spec),
    caSecretName: str(obj(spec.ca).secretName),
    acmeServer: str(acme.server),
    acmeEmail: str(acme.email),
    caGroup: o.metadata.labels?.['certdeck.io/ca'],
  });
}

// --- ACME Order / Challenge (FR-ACME-1) ----------------------------------------------------

export const OrderSummarySchema = z.object({
  name: z.string(),
  namespace: z.string().optional(),
  creationTimestamp: z.string().optional(),
  state: z.string().optional(),
  reason: z.string().optional(),
  url: z.string().optional(),
  dnsNames: z.array(z.string()),
  issuerRef: IssuerRefSchema,
  certificateRequest: z.string().optional(),
});
export type OrderSummary = z.infer<typeof OrderSummarySchema>;

export function orderSummary(o: KubeObject): OrderSummary {
  const spec = obj(o.spec);
  const status = obj(o.status);
  const owner = o.metadata.ownerReferences?.find((r) => r.kind === 'CertificateRequest');
  return omitUndefined({
    name: o.metadata.name,
    namespace: o.metadata.namespace,
    creationTimestamp: o.metadata.creationTimestamp,
    state: str(status.state),
    reason: str(status.reason),
    url: str(status.url),
    dnsNames: strs(spec.dnsNames).length
      ? strs(spec.dnsNames)
      : [str(spec.commonName)].filter((x): x is string => !!x),
    issuerRef: issuerRef(spec.issuerRef),
    certificateRequest: owner?.name,
  });
}

export const ChallengeSummarySchema = z.object({
  name: z.string(),
  namespace: z.string().optional(),
  creationTimestamp: z.string().optional(),
  state: z.string().optional(),
  reason: z.string().optional(),
  url: z.string().optional(),
  dnsName: z.string().optional(),
  type: z.string().optional(),
  solver: z.string().optional(),
  presented: z.boolean(),
  processing: z.boolean(),
  order: z.string().optional(),
});
export type ChallengeSummary = z.infer<typeof ChallengeSummarySchema>;

/** Human-readable solver, e.g. "HTTP-01 (Ingress nginx)" or "DNS-01 (cloudflare)". */
export function solverLabel(solver: unknown): string | undefined {
  const s = obj(solver);
  const http = obj(s.http01);
  if (Object.keys(http).length) {
    if (http.gatewayHTTPRoute) return 'HTTP-01 (Gateway API)';
    const ing = obj(http.ingress);
    const cls = str(ing.ingressClassName) ?? str(ing.class);
    return `HTTP-01 (Ingress${cls ? ` ${cls}` : ''})`;
  }
  const dns = obj(s.dns01);
  const provider = Object.keys(dns).find((k) => k !== 'cnameStrategy');
  return provider ? `DNS-01 (${provider})` : undefined;
}

export function challengeSummary(o: KubeObject): ChallengeSummary {
  const spec = obj(o.spec);
  const status = obj(o.status);
  const owner = o.metadata.ownerReferences?.find((r) => r.kind === 'Order');
  return omitUndefined({
    name: o.metadata.name,
    namespace: o.metadata.namespace,
    creationTimestamp: o.metadata.creationTimestamp,
    state: str(status.state),
    reason: str(status.reason),
    url: str(spec.url),
    dnsName: str(spec.dnsName),
    type: str(spec.type),
    solver: solverLabel(spec.solver),
    presented: status.presented === true,
    processing: status.processing === true,
    order: owner?.name,
  });
}
