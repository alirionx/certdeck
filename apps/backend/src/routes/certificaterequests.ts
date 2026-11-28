import {
  ApprovalBodySchema,
  OkSchema,
  CertificateRequestDetailSchema,
  CertificateRequestListSchema,
  ListQuerySchema,
  NamespacedParamsSchema,
  certificateRequestSummary,
  orderSummary,
  type CertificateRequestDetail,
  type RelatedRef,
} from '@certdeck/shared';
import type { AppContext } from '../context.js';
import { fromBase64 } from '../crypto/pem.js';
import { parseCertificates, parseCsr } from '../crypto/x509.js';
import { assertNamespaceAllowed, requireCertManager } from '../http/guards.js';
import type { App } from '../http/types.js';
import { decideRequest } from '../services/objects.js';

/** CertificateRequests: list (FR-CR-1) and detail with decoded CSR (FR-CR-2). */
export function certificateRequestRoutes(ctx: AppContext) {
  return async (app: App) => {
    app.addHook('preHandler', requireCertManager(ctx));

    app.get(
      '/certificaterequests',
      {
        schema: {
          tags: ['certificaterequests'],
          querystring: ListQuerySchema,
          response: { 200: CertificateRequestListSchema },
        },
      },
      async (req) => ({
        items: (await ctx.kube.list('certificaterequests', req.query.namespace)).map(
          certificateRequestSummary,
        ),
      }),
    );

    app.get(
      '/certificaterequests/:ns/:name',
      {
        schema: {
          tags: ['certificaterequests'],
          params: NamespacedParamsSchema,
          response: { 200: CertificateRequestDetailSchema },
        },
      },
      async (req) => {
        const { ns, name } = req.params;
        assertNamespaceAllowed(ctx, ns);
        const object = await ctx.kube.get('certificaterequests', ns, name);
        const summary = certificateRequestSummary(object);
        const spec = object.spec ?? {};
        const status = object.status ?? {};
        const out: CertificateRequestDetail = { object, summary, related: [] };
        try {
          out.csr = parseCsr(fromBase64(String(spec.request ?? '')));
        } catch (err) {
          out.csrError = (err as Error).message;
        }
        try {
          if (status.certificate)
            out.certificate = parseCertificates(fromBase64(String(status.certificate)));
          if (status.ca) out.ca = parseCertificates(fromBase64(String(status.ca)));
        } catch {
          // An unparsable issued certificate is shown as missing; the YAML tab still has it.
        }
        const related: RelatedRef[] = [];
        if (summary.certificate) {
          related.push({ kind: 'Certificate', name: summary.certificate, namespace: ns });
        }
        related.push({
          kind: summary.issuerRef.kind,
          name: summary.issuerRef.name,
          ...(summary.issuerRef.kind === 'Issuer' ? { namespace: ns } : {}),
        });
        const orders = await ctx.kube.list('orders', [ns]).catch(() => []);
        for (const o of orders) {
          if (o.metadata.ownerReferences?.some((r) => r.uid === object.metadata.uid)) {
            const s = orderSummary(o);
            related.push({
              kind: 'Order',
              name: s.name,
              namespace: ns,
              ...(s.state ? { detail: s.state } : {}),
            });
          }
        }
        out.related = related;
        return out;
      },
    );

    app.delete(
      '/certificaterequests/:ns/:name',
      {
        schema: {
          tags: ['certificaterequests'],
          params: NamespacedParamsSchema,
          response: { 200: OkSchema },
        },
      },
      async (req) => {
        assertNamespaceAllowed(ctx, req.params.ns);
        await ctx.kube.delete('certificaterequests', req.params.ns, req.params.name);
        return { ok: true as const };
      },
    );

    for (const [action, decision] of [
      ['approve', 'Approved'],
      ['deny', 'Denied'],
    ] as const) {
      app.post(
        `/certificaterequests/:ns/:name/${action}`,
        {
          schema: {
            tags: ['certificaterequests'],
            params: NamespacedParamsSchema,
            body: ApprovalBodySchema,
            response: { 200: OkSchema },
          },
        },
        async (req) => {
          assertNamespaceAllowed(ctx, req.params.ns);
          await decideRequest(
            ctx,
            req.params.ns,
            req.params.name,
            decision,
            req.body.reason,
            req.body.message,
          );
          return { ok: true as const };
        },
      );
    }
  };
}
