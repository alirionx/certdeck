import type { FastifyInstance } from 'fastify';
import { CSRF_HEADER, CSRF_HEADER_VALUE, ErrorCode } from '@certdeck/shared';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * FR-AUTH-33: every mutating API request needs `X-Requested-With: certdeck`. Browsers cannot set
 * custom headers cross-site without a CORS preflight, which this app never allows.
 * The OIDC callback is a GET navigation and is not affected.
 */
export function registerCsrfGuard(app: FastifyInstance): void {
  app.addHook('onRequest', async (req, reply) => {
    if (SAFE_METHODS.has(req.method) || !req.url.startsWith('/api/')) return;
    if (req.headers[CSRF_HEADER.toLowerCase()] !== CSRF_HEADER_VALUE) {
      return reply.status(403).send({
        code: ErrorCode.CsrfHeaderMissing,
        message: `Missing header ${CSRF_HEADER}: ${CSRF_HEADER_VALUE}`,
      });
    }
  });
}
