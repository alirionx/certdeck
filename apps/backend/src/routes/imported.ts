import {
  ANNOTATIONS,
  ExportBodySchema,
  ImportedDetailSchema,
  ImportedListSchema,
  LABELS,
  ListQuerySchema,
  NamespacedParamsSchema,
  OkSchema,
  issuerSummary,
  type ImportedSummary,
} from '@certdeck/shared';
import type { AppContext } from '../context.js';
import type { SecretMeta } from '../k8s/kube.js';
import { notFound } from '../http/errors.js';
import { sendFile } from '../http/download.js';
import { assertNamespaceAllowed, requireCertManager } from '../http/guards.js';
import type { App } from '../http/types.js';
import { exportSecret } from '../services/export.js';
import { readSecretCertificates } from '../services/secrets.js';

const SELECTOR = `${LABELS.imported}=true`;

/** List rows come from annotations only; no secret data is read (NFR-PERF-1, FR-IMP-3). */
function summary(s: SecretMeta): ImportedSummary {
  const a = s.annotations;
  return {
    name: s.name,
    namespace: s.namespace,
    ...(a[ANNOTATIONS.subject] ? { subject: a[ANNOTATIONS.subject] } : {}),
    ...(a[ANNOTATIONS.notAfter] ? { notAfter: a[ANNOTATIONS.notAfter] } : {}),
    isCA: a[ANNOTATIONS.isCA] === 'true',
    hasKey: a[ANNOTATIONS.hasKey] !== 'false',
    ...(a[ANNOTATIONS.sha256] ? { sha256: a[ANNOTATIONS.sha256] } : {}),
    ...(s.creationTimestamp ? { creationTimestamp: s.creationTimestamp } : {}),
  };
}

/** FR-IMP-4: imported certificates view, detail, delete and export. */
export function importedRoutes(ctx: AppContext) {
  return async (app: App) => {
    app.addHook('preHandler', requireCertManager(ctx));

    app.get(
      '/imported',
      {
        schema: {
          tags: ['imported'],
          querystring: ListQuerySchema,
          response: { 200: ImportedListSchema },
        },
      },
      async (req) => ({
        items: (
          await ctx.kube.listSecretMeta(req.query.namespace, { labelSelector: SELECTOR })
        ).map(summary),
      }),
    );

    const load = async (ns: string, name: string) => {
      assertNamespaceAllowed(ctx, ns);
      const meta = (await ctx.kube.listSecretMeta([ns], { labelSelector: SELECTOR })).find(
        (s) => s.name === name,
      );
      if (!meta) throw notFound(`Imported certificate ${ns}/${name}`);
      return meta;
    };

    app.get(
      '/imported/:ns/:name',
      {
        schema: {
          tags: ['imported'],
          params: NamespacedParamsSchema,
          response: { 200: ImportedDetailSchema },
        },
      },
      async (req) => {
        const { ns, name } = req.params;
        const meta = await load(ns, name);
        const [secret, issuers, clusterIssuers] = await Promise.all([
          readSecretCertificates(ctx.kube, ns, name),
          ctx.kube.list('issuers', [ns]),
          ns === ctx.config.clusterResourceNamespace
            ? ctx.kube.list('clusterissuers')
            : Promise.resolve([]),
        ]);
        return {
          summary: summary(meta),
          secret,
          issuers: [...issuers, ...clusterIssuers]
            .map(issuerSummary)
            .filter((i) => i.caSecretName === name),
        };
      },
    );

    app.delete(
      '/imported/:ns/:name',
      {
        schema: { tags: ['imported'], params: NamespacedParamsSchema, response: { 200: OkSchema } },
      },
      async (req) => {
        await load(req.params.ns, req.params.name);
        await ctx.kube.deleteSecret(req.params.ns, req.params.name);
        return { ok: true as const };
      },
    );

    app.post(
      '/imported/:ns/:name/export',
      { schema: { tags: ['imported'], params: NamespacedParamsSchema, body: ExportBodySchema } },
      async (req, reply) => {
        await load(req.params.ns, req.params.name);
        return sendFile(
          reply,
          await exportSecret(ctx, req.params.ns, req.params.name, req.params.name, req.body),
        );
      },
    );
  };
}
