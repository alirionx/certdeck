import {
  ClusterParamsSchema,
  IssuerDetailSchema,
  IssuerListSchema,
  ListQuerySchema,
  NamespacedParamsSchema,
  certificateSummary,
  issuerSummary,
  solverLabel,
  type IssuerDetail,
  type KubeObject,
} from '@certdeck/shared';
import type { AppContext } from '../context.js';
import { assertNamespaceAllowed, requireCertManager } from '../http/guards.js';
import type { App } from '../http/types.js';
import { readSecretCertificates } from '../services/secrets.js';

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};

/** Detail of an Issuer or ClusterIssuer (FR-ISS-2). */
async function issuerDetail(ctx: AppContext, object: KubeObject): Promise<IssuerDetail> {
  const summary = issuerSummary(object);
  const cluster = summary.kind === 'ClusterIssuer';
  // FR-ISS-5: ClusterIssuer secrets live in the cluster resource namespace.
  const secretNs = cluster ? ctx.config.clusterResourceNamespace : object.metadata.namespace!;
  const certs = await ctx.kube.list('certificates', cluster ? undefined : [secretNs]);
  const issuedCertificates = certs
    .map(certificateSummary)
    .filter(
      (c) =>
        c.issuerRef.name === summary.name &&
        c.issuerRef.kind === summary.kind &&
        c.issuerRef.group === 'cert-manager.io',
    );
  const out: IssuerDetail = { object, summary, issuedCertificates, related: [] };
  if (summary.type === 'CA' && summary.caSecretName) {
    out.caSecret = await readSecretCertificates(ctx.kube, secretNs, summary.caSecretName);
    out.related.push({
      kind: 'Secret',
      name: summary.caSecretName,
      namespace: secretNs,
      exists: out.caSecret.found,
    });
  }
  if (summary.type === 'ACME') {
    const acme = obj(object.spec?.acme);
    const st = obj(object.status?.acme);
    const solvers = Array.isArray(acme.solvers) ? acme.solvers : [];
    const pk = obj(acme.privateKeySecretRef);
    out.acme = {
      ...(summary.acmeServer ? { server: summary.acmeServer } : {}),
      ...(summary.acmeEmail ? { email: summary.acmeEmail } : {}),
      ...(summary.readyReason ? { accountStatus: summary.readyReason } : {}),
      ...(typeof st.uri === 'string' ? { accountURI: st.uri } : {}),
      ...(typeof pk.name === 'string' ? { privateKeySecretName: pk.name } : {}),
      solvers: solvers.map((s) => solverLabel(s) ?? 'unknown'),
    };
  }
  // CA wizard group (FR-CA-4): the CA certificate that backs this issuer.
  if (summary.caGroup) {
    const ca = certs
      .map(certificateSummary)
      .find(
        (c) => c.caGroup === summary.caGroup && c.isCA && c.secretName === summary.caSecretName,
      );
    if (ca)
      out.related.push({
        kind: 'Certificate',
        name: ca.name,
        namespace: ca.namespace,
        ready: ca.ready,
      });
  }
  return out;
}

/** Issuers (namespaced): list and detail (FR-ISS-1, FR-ISS-2). */
export function issuerRoutes(ctx: AppContext) {
  return async (app: App) => {
    app.addHook('preHandler', requireCertManager(ctx));
    app.get(
      '/issuers',
      {
        schema: {
          tags: ['issuers'],
          querystring: ListQuerySchema,
          response: { 200: IssuerListSchema },
        },
      },
      async (req) => ({
        items: (await ctx.kube.list('issuers', req.query.namespace)).map(issuerSummary),
      }),
    );
    app.get(
      '/issuers/:ns/:name',
      {
        schema: {
          tags: ['issuers'],
          params: NamespacedParamsSchema,
          response: { 200: IssuerDetailSchema },
        },
      },
      async (req) => {
        assertNamespaceAllowed(ctx, req.params.ns);
        return issuerDetail(ctx, await ctx.kube.get('issuers', req.params.ns, req.params.name));
      },
    );
  };
}

/** ClusterIssuers: list and detail (FR-ISS-1, FR-ISS-2). */
export function clusterIssuerRoutes(ctx: AppContext) {
  return async (app: App) => {
    app.addHook('preHandler', requireCertManager(ctx));
    app.get(
      '/clusterissuers',
      { schema: { tags: ['clusterissuers'], response: { 200: IssuerListSchema } } },
      async () => ({ items: (await ctx.kube.list('clusterissuers')).map(issuerSummary) }),
    );
    app.get(
      '/clusterissuers/:name',
      {
        schema: {
          tags: ['clusterissuers'],
          params: ClusterParamsSchema,
          response: { 200: IssuerDetailSchema },
        },
      },
      async (req) =>
        issuerDetail(ctx, await ctx.kube.get('clusterissuers', undefined, req.params.name)),
    );
  };
}
