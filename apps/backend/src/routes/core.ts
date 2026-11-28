import { z } from 'zod';
import {
  CreateSecretBodySchema,
  NamespaceSchema,
  K8sNameSchema,
  SecretMetaSchema,
  EventsQuerySchema,
  KubeEventSchema,
  NamespaceListSchema,
  SecretListQuerySchema,
  SecretListSchema,
} from '@certdeck/shared';
import type { AppContext } from '../context.js';
import { assertNamespaceAllowed } from '../http/guards.js';
import type { App } from '../http/types.js';

/** Namespaces, events and secret metadata (§9). Never returns secret data (FR-API-1). */
export function coreRoutes(ctx: AppContext) {
  return async (app: App) => {
    app.get(
      '/namespaces',
      { schema: { tags: ['core'], response: { 200: NamespaceListSchema } } },
      async () => ({ namespaces: await ctx.kube.listNamespaces() }),
    );

    app.get(
      '/events',
      {
        schema: {
          tags: ['core'],
          querystring: EventsQuerySchema,
          response: { 200: z.object({ items: z.array(KubeEventSchema) }) },
        },
      },
      async (req) => {
        const { kind, namespace, name } = req.query;
        assertNamespaceAllowed(ctx, namespace);
        return { items: await ctx.kube.listEvents(kind, namespace, name) };
      },
    );

    app.get(
      '/secrets',
      {
        schema: {
          tags: ['core'],
          querystring: SecretListQuerySchema,
          response: { 200: SecretListSchema },
        },
      },
      async (req) => {
        const { namespace, type } = req.query;
        assertNamespaceAllowed(ctx, namespace);
        const items = await ctx.kube.listSecretMeta(namespace ? [namespace] : undefined, {
          ...(type ? { type } : {}),
        });
        return {
          items: items
            .map((s) => ({
              name: s.name,
              namespace: s.namespace,
              ...(s.type ? { type: s.type } : {}),
              ...(s.creationTimestamp ? { creationTimestamp: s.creationTimestamp } : {}),
            }))
            .sort((a, b) => a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name)),
        };
      },
    );

    // FR-ISS-3: inline "create secret" for DNS-01 credentials. The values are write-only: the
    // response carries names and keys only (FR-API-1). Existing secrets are never overwritten.
    app.post(
      '/secrets',
      {
        schema: {
          tags: ['core'],
          body: CreateSecretBodySchema,
          response: { 201: SecretMetaSchema },
        },
      },
      async (req, reply) => {
        const namespace = NamespaceSchema.parse(req.body.namespace);
        const name = K8sNameSchema.parse(req.body.name);
        assertNamespaceAllowed(ctx, namespace);
        await ctx.kube.createSecret({
          metadata: { name, namespace, labels: { 'app.kubernetes.io/managed-by': 'certdeck' } },
          type: 'Opaque',
          data: Object.fromEntries(
            Object.entries(req.body.data).map(([k, v]) => [
              k,
              Buffer.from(v, 'utf8').toString('base64'),
            ]),
          ),
        });
        return reply
          .status(201)
          .send({ name, namespace, type: 'Opaque', keys: Object.keys(req.body.data) });
      },
    );
  };
}
