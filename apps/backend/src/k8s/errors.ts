import { ApiException } from '@kubernetes/client-node';
import { ErrorCode } from '@certdeck/shared';
import { AppError } from '../http/app-error.js';

interface K8sStatus {
  kind?: string;
  message?: string;
  reason?: string;
  details?: { causes?: { field?: string; message?: string; reason?: string }[] };
}

function parseStatus(body: unknown): K8sStatus | undefined {
  if (typeof body === 'string') {
    try {
      return JSON.parse(body) as K8sStatus;
    } catch {
      return body ? { message: body } : undefined;
    }
  }
  return body && typeof body === 'object' ? (body as K8sStatus) : undefined;
}

const CODE_BY_STATUS: Record<number, string> = {
  400: ErrorCode.ValidationFailed,
  404: ErrorCode.NotFound,
  409: ErrorCode.Conflict,
  422: ErrorCode.ValidationFailed,
};

const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
]);

function networkCode(err: unknown): string | undefined {
  let e: unknown = err;
  for (let i = 0; i < 4 && e && typeof e === 'object'; i++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string' && NETWORK_CODES.has(code)) return code;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

/**
 * Maps a Kubernetes client error to an {@link AppError}, passing the API server's status code and
 * message through (FR-API-2, FR-GEN-7: admission webhook rejections stay visible).
 * Returns undefined for errors that do not come from the Kubernetes client.
 */
export function mapKubernetesError(err: unknown): AppError | undefined {
  if (err instanceof AppError) return undefined;
  if (err instanceof ApiException) {
    const status = parseStatus(err.body);
    const code = err.code >= 400 && err.code < 600 ? err.code : 502;
    const causes = status?.details?.causes;
    return new AppError(
      code,
      CODE_BY_STATUS[code] ?? ErrorCode.KubernetesError,
      status?.message || `Kubernetes API error (HTTP ${err.code})`,
      {
        ...(status?.reason ? { reason: status.reason } : {}),
        ...(causes?.length ? { causes } : {}),
      },
    );
  }
  const net = networkCode(err);
  if (net) {
    return new AppError(
      502,
      ErrorCode.KubernetesUnreachable,
      `The Kubernetes API server is not reachable (${net})`,
    );
  }
  return undefined;
}

/** True if the error is a Kubernetes 404. */
export function isNotFound(err: unknown): boolean {
  return err instanceof ApiException && err.code === 404;
}

/** True if the error is a Kubernetes 409 (AlreadyExists or Conflict). */
export function isConflict(err: unknown): boolean {
  return err instanceof ApiException && err.code === 409;
}
