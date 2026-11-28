import {
  CertificateDetailSchema,
  CertificateListSchema,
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
import { readSecretCertificates } from '../services/secrets.js';

/** Certificates: list (FR-CERT-1) and detail (FR-CERT-2). Writes follow in M2. */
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
  };
}
