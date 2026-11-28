import type { App } from '../http/types.js';
import type { AppContext } from '../context.js';

/**
 * FR-HELM-3: liveness only checks the process; readiness checks the Kubernetes API.
 * A missing cert-manager does not make the pod unready (disabled mode instead).
 */
export function healthRoutes(ctx: AppContext) {
  return async (app: App) => {
    app.get('/healthz', { schema: { hide: true } }, async () => ({ status: 'ok' }));
    app.get('/readyz', { schema: { hide: true } }, async (_req, reply) => {
      const ok = await ctx.kubeReachable().catch(() => false);
      return reply.status(ok ? 200 : 503).send({ status: ok ? 'ok' : 'kubernetes-unreachable' });
    });
  };
}
