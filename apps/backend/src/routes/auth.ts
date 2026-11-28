import { randomUUID } from 'node:crypto';
import * as client from 'openid-client';
import { z } from 'zod';
import {
  AuthOptionsSchema,
  ChangePasswordBodySchema,
  ErrorCode,
  LoginBodySchema,
  LogoutResultSchema,
  MeSchema,
  OkSchema,
  type Me,
} from '@certdeck/shared';
import type { FastifyRequest } from 'fastify';
import type { AppContext } from '../context.js';
import { currentUser, requireAuthEnabled } from '../auth/guards.js';
import { usernameFromClaim, type OidcClaims } from '../auth/oidc.js';
import { startSession } from '../auth/plugin.js';
import { AppError } from '../http/app-error.js';
import type { App } from '../http/types.js';
import { isConflict } from '../k8s/errors.js';

const INVALID_LOGIN = 'Invalid username or password'; // FR-AUTH-13: never say which part was wrong

function callbackUrl(req: FastifyRequest, configured: string): string {
  return configured || `${req.protocol}://${req.host}/api/v1/auth/oidc/callback`;
}

/** Only same-origin paths are accepted as post-login redirect (no open redirect). */
function safeRedirect(v: unknown): string {
  return typeof v === 'string' && v.startsWith('/') && !v.startsWith('//') && !v.startsWith('/\\')
    ? v
    : '/';
}

async function me(ctx: AppContext, req: FastifyRequest): Promise<Me> {
  const u = currentUser(req);
  if (!ctx.config.authEnabled || !ctx.auth) {
    return { username: u.name, source: 'none', authEnabled: false, bootstrapPasswordHint: false };
  }
  const r = await ctx.auth.users.cached(u.name);
  return {
    username: u.name,
    ...(r?.displayName ? { displayName: r.displayName } : {}),
    ...(r?.email ? { email: r.email } : {}),
    source: r?.source ?? 'local',
    authEnabled: true,
    bootstrapPasswordHint: !!r?.bootstrap && !r.passwordChangedAt,
  };
}

/** §7.2–7.4: local login, OIDC login, session, logout, own password. */
export function authRoutes(ctx: AppContext) {
  return async (app: App) => {
    app.get(
      '/auth/options',
      { schema: { tags: ['auth'], response: { 200: AuthOptionsSchema } } },
      async () => {
        if (!ctx.config.authEnabled || !ctx.auth)
          return { authEnabled: false, localEnabled: false, oidc: null };
        const s = await ctx.auth.oidc.settings().catch(() => undefined);
        return {
          authEnabled: true,
          localEnabled: ctx.config.auth.localEnabled,
          oidc: s?.enabled ? { displayName: s.displayName } : null,
        };
      },
    );

    app.post(
      '/auth/login',
      {
        // Request bodies are never logged; passwords stay out of the logs (NFR-SEC-1).
        schema: { tags: ['auth'], body: LoginBodySchema, response: { 200: MeSchema } },
      },
      async (req, reply) => {
        const auth = requireAuthEnabled(ctx);
        if (!ctx.config.auth.localEnabled) {
          throw new AppError(
            403,
            ErrorCode.Unauthorized,
            'Local login is disabled; use single sign-on',
          );
        }
        const { username, password } = req.body;
        const wait = auth.limiter.blockedFor(req.ip, username);
        if (wait > 0) {
          void reply.header('Retry-After', String(wait));
          throw new AppError(
            429,
            ErrorCode.RateLimited,
            `Too many failed attempts. Try again in ${Math.ceil(wait / 60)} minutes.`,
          );
        }
        const user = await auth.users.verifyLocal(username, password);
        if (!user) {
          auth.limiter.fail(req.ip, username);
          req.log.info({ username, ip: req.ip }, 'login failed');
          throw new AppError(401, ErrorCode.Unauthorized, INVALID_LOGIN);
        }
        auth.limiter.succeed(req.ip, username);
        startSession(req, ctx, user.name, 'local');
        req.user = { name: user.name, source: 'local' };
        await auth.users.recordLogin(user.name);
        req.log.info({ username: user.name }, 'login');
        return me(ctx, req);
      },
    );

    app.post(
      '/auth/logout',
      { schema: { tags: ['auth'], response: { 200: LogoutResultSchema } } },
      async (req) => {
        if (!ctx.config.authEnabled || !ctx.auth) return {};
        let endSessionUrl: string | undefined;
        // FR-AUTH-34: RP-initiated logout at the IdP for OIDC sessions.
        if (req.session.get('src') === 'oidc') {
          const active = await ctx.auth.oidc.active().catch(() => undefined);
          if (active) {
            endSessionUrl = ctx.auth.oidc.client.endSessionUrl(
              active.config,
              req.session.get('idt'),
              `${req.protocol}://${req.host}/login`,
            );
          }
        }
        req.session.delete();
        return endSessionUrl ? { endSessionUrl } : {};
      },
    );

    app.get('/auth/me', { schema: { tags: ['auth'], response: { 200: MeSchema } } }, async (req) =>
      me(ctx, req),
    );

    app.post(
      '/auth/password',
      { schema: { tags: ['auth'], body: ChangePasswordBodySchema, response: { 200: OkSchema } } },
      async (req) => {
        const auth = requireAuthEnabled(ctx);
        const u = currentUser(req);
        if (u.source !== 'local')
          throw new AppError(
            400,
            ErrorCode.ValidationFailed,
            'OIDC users change their password at the identity provider',
          );
        const wait = auth.limiter.blockedFor(req.ip, u.name);
        if (wait > 0) throw new AppError(429, ErrorCode.RateLimited, 'Too many failed attempts');
        if (!(await auth.users.verifyLocal(u.name, req.body.currentPassword))) {
          auth.limiter.fail(req.ip, u.name);
          throw new AppError(400, ErrorCode.ValidationFailed, 'The current password is wrong');
        }
        await auth.users.setPassword(u.name, req.body.newPassword);
        return { ok: true as const };
      },
    );

    // --- OIDC (FR-AUTH-20..23) ------------------------------------------------------------

    app.get(
      '/auth/oidc/login',
      {
        schema: {
          tags: ['auth'],
          querystring: z.object({ redirect: z.string().max(2048).optional() }),
        },
      },
      async (req, reply) => {
        const auth = requireAuthEnabled(ctx);
        const active = await auth.oidc.active();
        if (!active) throw new AppError(404, ErrorCode.NotFound, 'Single sign-on is not enabled');
        const flow = {
          state: client.randomState(),
          nonce: client.randomNonce(),
          verifier: client.randomPKCECodeVerifier(),
          redirect: safeRedirect(req.query.redirect),
        };
        req.session.set('flow', flow);
        req.session.options({ maxAge: 600 });
        const url = await auth.oidc.client.authorizationUrl(
          active.config,
          callbackUrl(req, active.settings.redirectURL),
          active.settings.scopes,
          flow,
        );
        return reply.redirect(url);
      },
    );

    app.get(
      '/auth/oidc/callback',
      { schema: { tags: ['auth'], hide: true } },
      async (req, reply) => {
        const fail = (code: string) => reply.redirect(`/login?error=${code}`);
        if (!ctx.config.authEnabled || !ctx.auth) return fail('oidc_failed');
        const auth = ctx.auth;
        const flow = req.session.get('flow');
        req.session.set('flow', undefined);
        const query = new URL(req.url, 'http://x').searchParams;
        if (query.get('error'))
          return fail(query.get('error') === 'access_denied' ? 'oidc_cancelled' : 'oidc_failed');
        if (!flow) return fail('oidc_failed');
        let claims: OidcClaims;
        let idToken: string | undefined;
        let settings;
        try {
          const active = await auth.oidc.active();
          if (!active) return fail('oidc_failed');
          settings = active.settings;
          const cb = new URL(callbackUrl(req, settings.redirectURL));
          cb.search = query.toString();
          ({ claims, idToken } = await auth.oidc.client.exchange(active.config, cb, flow));
        } catch (err) {
          req.log.warn({ err: (err as Error).message }, 'OIDC callback failed');
          return fail('oidc_failed');
        }

        // FR-AUTH-23: optional login restrictions (not roles).
        const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : '';
        const groupsRaw = claims[settings.groupsClaim];
        const groups = Array.isArray(groupsRaw)
          ? groupsRaw.map(String)
          : typeof groupsRaw === 'string'
            ? [groupsRaw]
            : [];
        if (
          settings.allowedGroups.length &&
          !groups.some((g) => settings.allowedGroups.includes(g))
        ) {
          req.log.info({ sub: claims.sub }, 'OIDC login rejected: group not allowed');
          return fail('oidc_no_access');
        }
        if (
          settings.allowedEmailDomains.length &&
          !settings.allowedEmailDomains.some((d) => email.endsWith(`@${d.toLowerCase()}`))
        ) {
          req.log.info({ sub: claims.sub }, 'OIDC login rejected: email domain not allowed');
          return fail('oidc_no_access');
        }

        // FR-AUTH-22: match by issuer + sub, auto-provision if enabled.
        let user = await auth.users.findOidc(claims.iss, claims.sub);
        if (!user) {
          if (!settings.autoProvision) return fail('oidc_unknown_user');
          const claimValue = [claims[settings.usernameClaim], claims.email, claims.sub].find(
            (v): v is string => typeof v === 'string' && v.length > 0,
          )!;
          const base = usernameFromClaim(claimValue);
          const name = typeof claims.name === 'string' ? claims.name : undefined;
          for (let i = 0; i < 20 && !user; i++) {
            const username = i === 0 ? base : `${base}-${i + 1}`;
            try {
              user = await auth.users.createOidc({
                username,
                ...(name ? { displayName: name } : {}),
                ...(email ? { email } : {}),
                issuer: claims.iss,
                subject: claims.sub,
              });
              req.log.info({ username }, 'OIDC user provisioned');
            } catch (err) {
              if (!isConflict(err)) throw err;
            }
          }
          if (!user)
            user = await auth.users.createOidc({
              username: `${base.slice(0, 40)}-${randomUUID().slice(0, 8)}`,
              issuer: claims.iss,
              subject: claims.sub,
            });
        }
        if (user.disabled) return fail('oidc_no_access');
        startSession(req, ctx, user.name, 'oidc', idToken);
        await auth.users.recordLogin(user.name);
        req.log.info({ username: user.name }, 'login (OIDC)');
        return reply.redirect(flow.redirect);
      },
    );
  };
}
