import type { FastifyError, FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { ErrorCode, type ApiErrorBody } from '@certdeck/shared';
import { mapKubernetesError } from '../k8s/errors.js';
import { AppError } from './app-error.js';

export { AppError };

export const notFound = (what: string) =>
  new AppError(404, ErrorCode.NotFound, `${what} not found`);
export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, ErrorCode.ValidationFailed, message, details);
export const conflict = (message: string, details?: unknown) =>
  new AppError(409, ErrorCode.Conflict, message, details);

/** Maps any thrown value to the single API error shape. */
export function toErrorResponse(err: unknown): { status: number; body: ApiErrorBody } {
  if (err instanceof AppError) {
    return {
      status: err.statusCode,
      body: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    };
  }
  if (hasZodFastifySchemaValidationErrors(err)) {
    return {
      status: 400,
      body: {
        code: ErrorCode.ValidationFailed,
        message: 'Request validation failed',
        details: err.validation.map((v) => ({
          path: v.instancePath,
          message: v.message,
        })),
      },
    };
  }
  const k8s = mapKubernetesError(err);
  if (k8s) return { status: k8s.statusCode, body: toErrorResponse(k8s).body };
  const fe = err as Partial<FastifyError>;
  if (typeof fe.statusCode === 'number' && fe.statusCode >= 400 && fe.statusCode < 500) {
    const code =
      fe.statusCode === 413
        ? ErrorCode.PayloadTooLarge
        : fe.statusCode === 429
          ? ErrorCode.RateLimited
          : ErrorCode.ValidationFailed;
    return { status: fe.statusCode, body: { code, message: fe.message ?? 'Bad request' } };
  }
  return { status: 500, body: { code: ErrorCode.Internal, message: 'Internal server error' } };
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((err, req, reply) => {
    const { status, body } = toErrorResponse(err);
    // Only the error itself is logged, never the request body (NFR-SEC-1).
    if (status >= 500) req.log.error({ err }, 'request failed');
    else req.log.debug({ code: body.code, status }, 'request rejected');
    void reply.status(status).send(body);
  });
  app.setNotFoundHandler((req, reply) => {
    void reply
      .status(404)
      .send({ code: ErrorCode.NotFound, message: `Route ${req.method} ${req.url} not found` });
  });
}
