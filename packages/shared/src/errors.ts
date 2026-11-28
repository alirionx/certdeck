import { z } from 'zod';

/** Error codes the API returns in addition to the HTTP status (FR-API-2). */
export const ErrorCode = {
  CertManagerNotInstalled: 'CERT_MANAGER_NOT_INSTALLED',
  AuthDisabled: 'AUTH_DISABLED',
  Unauthorized: 'UNAUTHORIZED',
  CsrfHeaderMissing: 'CSRF_HEADER_MISSING',
  ValidationFailed: 'VALIDATION_FAILED',
  NotFound: 'NOT_FOUND',
  Conflict: 'CONFLICT',
  RateLimited: 'RATE_LIMITED',
  KubernetesError: 'KUBERNETES_ERROR',
  KubernetesUnreachable: 'KUBERNETES_UNREACHABLE',
  PayloadTooLarge: 'PAYLOAD_TOO_LARGE',
  Internal: 'INTERNAL_ERROR',
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/** The single error shape of the API (FR-API-2). */
export const ApiErrorBodySchema = z.object({
  code: z.string(),
  message: z.string(),
  details: z.unknown().optional(),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;
