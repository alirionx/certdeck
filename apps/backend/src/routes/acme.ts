import {
  OkSchema,
  ChallengeDetailSchema,
  ChallengeListSchema,
  ListQuerySchema,
  NamespacedParamsSchema,
  OrderDetailSchema,
  OrderListSchema,
  challengeSummary,
  orderSummary,
  type RelatedRef,
} from '@certdeck/shared';
import type { AppContext } from '../context.js';
import { assertNamespaceAllowed, requireCertManager } from '../http/guards.js';
import type { App } from '../http/types.js';

/** ACME Orders and Challenges: read-only (FR-ACME-1) plus delete to force a retry (FR-ACME-2). */
export function acmeRoutes(ctx: AppContext) {
  return async (app: App) => {
    app.addHook('preHandler', requireCertManager(ctx));

    app.get(
      '/acme/orders',
      {
        schema: {
          tags: ['acme'],
          querystring: ListQuerySchema,
          response: { 200: OrderListSchema },
        },
      },
      async (req) => ({
        items: (await ctx.kube.list('orders', req.query.namespace)).map(orderSummary),
      }),
    );
    app.get(
      '/acme/orders/:ns/:name',
      {
        schema: {
          tags: ['acme'],
          params: NamespacedParamsSchema,
          response: { 200: OrderDetailSchema },
        },
      },
      async (req) => {
        const { ns, name } = req.params;
        assertNamespaceAllowed(ctx, ns);
        const object = await ctx.kube.get('orders', ns, name);
        const summary = orderSummary(object);
        const challenges = (await ctx.kube.list('challenges', [ns]))
          .filter((c) => c.metadata.ownerReferences?.some((o) => o.uid === object.metadata.uid))
          .map(challengeSummary);
        const related: RelatedRef[] = summary.certificateRequest
          ? [{ kind: 'CertificateRequest', name: summary.certificateRequest, namespace: ns }]
          : [];
        return { object, summary, challenges, related };
      },
    );

    app.get(
      '/acme/challenges',
      {
        schema: {
          tags: ['acme'],
          querystring: ListQuerySchema,
          response: { 200: ChallengeListSchema },
        },
      },
      async (req) => ({
        items: (await ctx.kube.list('challenges', req.query.namespace)).map(challengeSummary),
      }),
    );
    app.get(
      '/acme/challenges/:ns/:name',
      {
        schema: {
          tags: ['acme'],
          params: NamespacedParamsSchema,
          response: { 200: ChallengeDetailSchema },
        },
      },
      async (req) => {
        const { ns, name } = req.params;
        assertNamespaceAllowed(ctx, ns);
        const object = await ctx.kube.get('challenges', ns, name);
        const summary = challengeSummary(object);
        const related: RelatedRef[] = summary.order
          ? [{ kind: 'Order', name: summary.order, namespace: ns }]
          : [];
        return { object, summary, related };
      },
    );

    for (const type of ['orders', 'challenges'] as const) {
      app.delete(
        `/acme/${type}/:ns/:name`,
        { schema: { tags: ['acme'], params: NamespacedParamsSchema, response: { 200: OkSchema } } },
        async (req) => {
          assertNamespaceAllowed(ctx, req.params.ns);
          await ctx.kube.delete(type, req.params.ns, req.params.name);
          return { ok: true as const };
        },
      );
    }
  };
}
