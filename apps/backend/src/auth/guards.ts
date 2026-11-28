import type { FastifyRequest } from 'fastify';
import { ErrorCode } from '@certdeck/shared';
import type { AppContext } from '../context.js';
import { AppError } from '../http/app-error.js';
import type { AuthContext, RequestUser } from './context.js';

/** ADR-0002: user and OIDC management only exist with authentication enabled. */
export function requireAuthEnabled(ctx: AppContext): AuthContext {
  if (!ctx.config.authEnabled || !ctx.auth) {
    throw new AppError(409, ErrorCode.AuthDisabled, 'Authentication is disabled in local mode');
  }
  return ctx.auth;
}

export function currentUser(req: FastifyRequest): RequestUser {
  if (!req.user)
    throw new AppError(401, ErrorCode.Unauthorized, 'Not signed in or session expired');
  return req.user;
}
