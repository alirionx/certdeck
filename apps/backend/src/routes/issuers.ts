import {
  ExportBodySchema,
  DryRunQuerySchema,
  KubeObjectSchema,
  OkSchema,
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
import { badRequest } from '../http/errors.js';
import { sendFile } from '../http/download.js';
import { exportSecret } from '../services/export.js';
import { validateObject } from '../services/objects.js';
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

/** FR-EXP-1: CA issuers export their CA secret. */
function caSecretOf(o: KubeObject): string {
  const s = issuerSummary(o);
  if (s.type !== 'CA' || !s.caSecretName) throw badRequest('Only CA issuers can be exported');
  return s.caSecretName;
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
    app.post(
      '/issuers',
      {
        schema: {
          tags: ['issuers'],
          querystring: DryRunQuerySchema,
          body: KubeObjectSchema,
          response: { 201: KubeObjectSchema },
        },
      },
      async (req, reply) => {
        const obj = validateObject(ctx, 'issuers', req.body);
        return reply
          .status(201)
          .send(await ctx.kube.create('issuers', obj, { dryRun: req.query.dryRun }));
      },
    );
    app.put(
      '/issuers/:ns/:name',
      {
        schema: {
          tags: ['issuers'],
          params: NamespacedParamsSchema,
          querystring: DryRunQuerySchema,
          body: KubeObjectSchema,
          response: { 200: KubeObjectSchema },
        },
      },
      async (req) =>
        ctx.kube.replace('issuers', validateObject(ctx, 'issuers', req.body, req.params), {
          dryRun: req.query.dryRun,
        }),
    );
    app.post(
      '/issuers/:ns/:name/export',
      { schema: { tags: ['issuers'], params: NamespacedParamsSchema, body: ExportBodySchema } },
      async (req, reply) => {
        const { ns, name } = req.params;
        assertNamespaceAllowed(ctx, ns);
        const secret = caSecretOf(await ctx.kube.get('issuers', ns, name));
        return sendFile(reply, await exportSecret(ctx, ns, secret, name, req.body));
      },
    );
    app.delete(
      '/issuers/:ns/:name',
      {
        schema: { tags: ['issuers'], params: NamespacedParamsSchema, response: { 200: OkSchema } },
      },
      async (req) => {
        assertNamespaceAllowed(ctx, req.params.ns);
        await ctx.kube.delete('issuers', req.params.ns, req.params.name);
        return { ok: true as const };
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
    app.post(
      '/clusterissuers',
      {
        schema: {
          tags: ['clusterissuers'],
          querystring: DryRunQuerySchema,
          body: KubeObjectSchema,
          response: { 201: KubeObjectSchema },
        },
      },
      async (req, reply) => {
        const obj = validateObject(ctx, 'clusterissuers', req.body);
        return reply
          .status(201)
          .send(await ctx.kube.create('clusterissuers', obj, { dryRun: req.query.dryRun }));
      },
    );
    app.put(
      '/clusterissuers/:name',
      {
        schema: {
          tags: ['clusterissuers'],
          params: ClusterParamsSchema,
          querystring: DryRunQuerySchema,
          body: KubeObjectSchema,
          response: { 200: KubeObjectSchema },
        },
      },
      async (req) =>
        ctx.kube.replace(
          'clusterissuers',
          validateObject(ctx, 'clusterissuers', req.body, req.params),
          {
            dryRun: req.query.dryRun,
          },
        ),
    );
    app.post(
      '/clusterissuers/:name/export',
      { schema: { tags: ['clusterissuers'], params: ClusterParamsSchema, body: ExportBodySchema } },
      async (req, reply) => {
        const secret = caSecretOf(await ctx.kube.get('clusterissuers', undefined, req.params.name));
        const ns = ctx.config.clusterResourceNamespace;
        return sendFile(reply, await exportSecret(ctx, ns, secret, req.params.name, req.body));
      },
    );
    app.delete(
      '/clusterissuers/:name',
      {
        schema: {
          tags: ['clusterissuers'],
          params: ClusterParamsSchema,
          response: { 200: OkSchema },
        },
      },
      async (req) => {
        await ctx.kube.delete('clusterissuers', undefined, req.params.name);
        return { ok: true as const };
      },
    );
  };
}
