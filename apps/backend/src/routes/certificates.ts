import {
  CertificateDetailSchema,
  CertificateListSchema,
  DeleteCertificateQuerySchema,
  ExportBodySchema,
  DryRunQuerySchema,
  KubeObjectSchema,
  OkSchema,
  ListQuerySchema,
  NamespacedParamsSchema,
  certificateRequestSummary,
  certificateSummary,
  issuerSummary,
  type RelatedRef,
} from '@certdeck/shared';
import type { AppContext } from '../context.js';
import { assertNamespaceAllowed, requireCertManager } from '../http/guards.js';
import type { App } from '../http/types.js';
import { sendFile } from '../http/download.js';
import { isNotFound } from '../k8s/errors.js';
import { exportSecret } from '../services/export.js';
import { renewCertificate, validateObject } from '../services/objects.js';
import { readSecretCertificates } from '../services/secrets.js';

/** Certificates: list (FR-CERT-1), detail (FR-CERT-2), create/edit (FR-CERT-3/4), renew, delete. */
export function certificateRoutes(ctx: AppContext) {
  return async (app: App) => {
    app.addHook('preHandler', requireCertManager(ctx));

    app.get(
      '/certificates',
      {
        schema: {
          tags: ['certificates'],
          querystring: ListQuerySchema,
          response: { 200: CertificateListSchema },
        },
      },
      async (req) => ({
        items: (await ctx.kube.list('certificates', req.query.namespace)).map(certificateSummary),
      }),
    );

    app.get(
      '/certificates/:ns/:name',
      {
        schema: {
          tags: ['certificates'],
          params: NamespacedParamsSchema,
          response: { 200: CertificateDetailSchema },
        },
      },
      async (req) => {
        const { ns, name } = req.params;
        assertNamespaceAllowed(ctx, ns);
        const object = await ctx.kube.get('certificates', ns, name);
        const summary = certificateSummary(object);
        const ref = summary.issuerRef;
        const [secret, requests, issuer] = await Promise.all([
          readSecretCertificates(ctx.kube, ns, summary.secretName),
          ctx.kube.list('certificaterequests', [ns]),
          ref.group === 'cert-manager.io' && (ref.kind === 'Issuer' || ref.kind === 'ClusterIssuer')
            ? ctx.kube
                .getOptional(
                  ref.kind === 'Issuer' ? 'issuers' : 'clusterissuers',
                  ref.kind === 'Issuer' ? ns : undefined,
                  ref.name,
                )
                .catch(() => undefined)
            : Promise.resolve(undefined),
        ]);
        const related: RelatedRef[] = [
          { kind: 'Secret', name: summary.secretName, namespace: ns, exists: secret.found },
          {
            kind: ref.kind,
            name: ref.name,
            ...(ref.kind === 'Issuer' ? { namespace: ns } : {}),
            exists: !!issuer,
            ...(issuer ? { ready: issuerSummary(issuer).ready } : {}),
            ...(ref.group !== 'cert-manager.io' ? { detail: ref.group } : {}),
          },
          ...requests
            .filter((r) =>
              r.metadata.ownerReferences?.some(
                (o) => o.kind === 'Certificate' && o.uid === object.metadata.uid,
              ),
            )
            .map((r) => {
              const s = certificateRequestSummary(r);
              return {
                kind: 'CertificateRequest',
                name: s.name,
                namespace: ns,
                ready: s.ready,
                detail: s.approval,
              };
            })
            .sort((a, b) => b.name.localeCompare(a.name)),
        ];
        return { object, summary, secret, related };
      },
    );

    app.post(
      '/certificates',
      {
        schema: {
          tags: ['certificates'],
          querystring: DryRunQuerySchema,
          body: KubeObjectSchema,
          response: { 201: KubeObjectSchema },
        },
      },
      async (req, reply) => {
        const obj = validateObject(ctx, 'certificates', req.body);
        const created = await ctx.kube.create('certificates', obj, { dryRun: req.query.dryRun });
        return reply.status(201).send(created);
      },
    );

    app.put(
      '/certificates/:ns/:name',
      {
        schema: {
          tags: ['certificates'],
          params: NamespacedParamsSchema,
          querystring: DryRunQuerySchema,
          body: KubeObjectSchema,
          response: { 200: KubeObjectSchema },
        },
      },
      async (req) => {
        const obj = validateObject(ctx, 'certificates', req.body, req.params);
        return ctx.kube.replace('certificates', obj, { dryRun: req.query.dryRun });
      },
    );

    app.delete(
      '/certificates/:ns/:name',
      {
        schema: {
          tags: ['certificates'],
          params: NamespacedParamsSchema,
          querystring: DeleteCertificateQuerySchema,
          response: { 200: OkSchema },
        },
      },
      async (req) => {
        const { ns, name } = req.params;
        assertNamespaceAllowed(ctx, ns);
        const cert = await ctx.kube.get('certificates', ns, name);
        await ctx.kube.delete('certificates', ns, name);
        // FR-CERT-6: optionally also delete the generated secret (default off).
        const secretName = certificateSummary(cert).secretName;
        if (req.query.deleteSecret && secretName) {
          await ctx.kube.deleteSecret(ns, secretName).catch((err: unknown) => {
            if (!isNotFound(err)) throw err;
          });
        }
        return { ok: true as const };
      },
    );

    app.post(
      '/certificates/:ns/:name/renew',
      {
        schema: {
          tags: ['certificates'],
          params: NamespacedParamsSchema,
          response: { 200: OkSchema },
        },
      },
      async (req) => {
        assertNamespaceAllowed(ctx, req.params.ns);
        await renewCertificate(ctx, req.params.ns, req.params.name);
        return { ok: true as const };
      },
    );

    // FR-CERT-7 / FR-EXP-1: export from the certificate's secret.
    app.post(
      '/certificates/:ns/:name/export',
      {
        schema: { tags: ['certificates'], params: NamespacedParamsSchema, body: ExportBodySchema },
      },
      async (req, reply) => {
        const { ns, name } = req.params;
        assertNamespaceAllowed(ctx, ns);
        const cert = certificateSummary(await ctx.kube.get('certificates', ns, name));
        return sendFile(reply, await exportSecret(ctx, ns, cert.secretName, name, req.body));
      },
    );
  };
}
