import { SystemStatusSchema, type SystemStatus } from '@certdeck/shared';
import type { App } from '../http/types.js';
import type { AppContext } from '../context.js';

export function systemStatus(ctx: AppContext): SystemStatus {
  const { config } = ctx;
  return {
    mode: config.mode,
    authEnabled: config.authEnabled,
    certManager: ctx.certManager.current(),
    appVersion: config.appVersion,
    expiryWarningDays: config.expiryWarningDays,
    clusterResourceNamespace: config.clusterResourceNamespace,
  };
}

/** FR-CM-3 status and the FR-CM-2 "Re-check" action. */
export function systemRoutes(ctx: AppContext) {
  return async (app: App) => {
    app.get(
      '/system/status',
      { schema: { tags: ['system'], response: { 200: SystemStatusSchema } } },
      async () => systemStatus(ctx),
    );
    app.post(
      '/system/recheck',
      { schema: { tags: ['system'], response: { 200: SystemStatusSchema } } },
      async () => {
        await ctx.certManager.recheck();
        return systemStatus(ctx);
      },
    );
  };
}
