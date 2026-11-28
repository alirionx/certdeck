import { z } from 'zod';
import {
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
  };
}
