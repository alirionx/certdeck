import {
  OidcSettingsBodySchema,
  OidcSettingsSchema,
  OidcTestBodySchema,
  OidcTestResultSchema,
} from '@certdeck/shared';
import type { AppContext } from '../context.js';
import { requireAuthEnabled } from '../auth/guards.js';
import type { App } from '../http/types.js';

/** FR-AUTH-24: OIDC settings in the UI (the client secret is write-only) and "Test discovery". */
export function settingsRoutes(ctx: AppContext) {
  return async (app: App) => {
    app.get(
      '/settings/oidc',
      { schema: { tags: ['settings'], response: { 200: OidcSettingsSchema } } },
      async () => requireAuthEnabled(ctx).oidc.settings(),
    );
    app.put(
      '/settings/oidc',
      {
        schema: {
          tags: ['settings'],
          body: OidcSettingsBodySchema,
          response: { 200: OidcSettingsSchema },
        },
      },
      async (req) => requireAuthEnabled(ctx).oidc.save(req.body),
    );
    app.post(
      '/settings/oidc/test',
      {
        schema: {
          tags: ['settings'],
          body: OidcTestBodySchema,
          response: { 200: OidcTestResultSchema },
        },
      },
      async (req) => requireAuthEnabled(ctx).oidc.test(req.body.issuerURL),
    );
  };
}
