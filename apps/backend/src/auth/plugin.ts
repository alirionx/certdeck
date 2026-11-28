import secureSession from '@fastify/secure-session';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ErrorCode } from '@certdeck/shared';
import type { AppContext } from '../context.js';
import type { RequestUser } from './context.js';

export const SESSION_COOKIE = 'certdeck_session';

/** Endpoints reachable without a session. */
const PUBLIC = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/logout',
  '/api/v1/auth/options',
  '/api/v1/auth/oidc/login',
  '/api/v1/auth/oidc/callback',
  '/api/v1/system/status',
]);

/** Throttles cookie rewrites for the idle timeout to once a minute. */
const ACTIVITY_RESOLUTION_MS = 60_000;

/** Starts a session after a successful login (local or OIDC). */
export function startSession(
  req: FastifyRequest,
  ctx: AppContext,
  user: string,
  src: 'local' | 'oidc',
  idToken?: string,
) {
  const now = Date.now();
  // A fresh cookie on login prevents session fixation.
  req.session.regenerate();
  req.session.set('user', user);
  req.session.set('src', src);
  req.session.set('iat', now);
  req.session.set('lat', now);
  if (idToken && idToken.length < 2500) req.session.set('idt', idToken);
  req.session.options({ maxAge: Math.floor(ctx.config.auth.sessionTtlMs / 1000) });
}

/**
 * FR-AUTH-30..33: encrypted, signed session cookies; absolute lifetime and idle timeout; the User
 * CR is checked on every request (cached ≤ 30 s) so disabled or deleted users are logged out.
 */
export async function registerAuth(app: FastifyInstance, ctx: AppContext): Promise<void> {
  app.decorateRequest('user', null);
  const auth = ctx.auth;
  if (!ctx.config.authEnabled || !auth) {
    // Local mode: no authentication (FR-MODE-1).
    app.addHook('onRequest', async (req) => {
      req.user = { name: 'local', source: 'none' };
    });
    return;
  }
  await app.register(secureSession, {
    key: auth.sessionKey,
    cookieName: SESSION_COOKIE,
    expiry: Math.floor(ctx.config.auth.sessionTtlMs / 1000),
    cookie: {
      path: '/',
      httpOnly: true,
      secure: !ctx.config.auth.insecureCookies,
      sameSite: 'lax',
    },
  });

  app.addHook('onRequest', async (req, reply) => {
    const user = await sessionUser(req, ctx);
    req.user = user;
    const path = req.url.split('?')[0]!;
    if (!path.startsWith('/api/') || PUBLIC.has(path) || user) return;
    // Swagger UI is protected as well once auth is on.
    return reply
      .status(401)
      .send({ code: ErrorCode.Unauthorized, message: 'Not signed in or session expired' });
  });
}

async function sessionUser(req: FastifyRequest, ctx: AppContext): Promise<RequestUser | null> {
  const s = req.session;
  const name = s.get('user');
  if (!name) return null;
  const now = Date.now();
  const iat = s.get('iat') ?? 0;
  const lat = s.get('lat') ?? 0;
  const { sessionTtlMs, idleTimeoutMs } = ctx.config.auth;
  if (now - iat > sessionTtlMs || now - lat > idleTimeoutMs) {
    s.delete();
    return null;
  }
  const record = await ctx.auth!.users.cached(name).catch(() => undefined);
  if (!record || record.disabled) {
    s.delete();
    return null;
  }
  if (now - lat > ACTIVITY_RESOLUTION_MS) {
    s.set('lat', now);
    // Keep the absolute expiry: the cookie lives until iat + TTL, not longer.
    s.options({ maxAge: Math.max(1, Math.floor((iat + sessionTtlMs - now) / 1000)) });
  }
  return { name, source: record.source };
}
