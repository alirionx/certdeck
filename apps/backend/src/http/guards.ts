import type { preHandlerAsyncHookHandler } from 'fastify';
import { ErrorCode } from '@certdeck/shared';
import type { AppContext } from '../context.js';
import { AppError } from './app-error.js';

/** FR-CM-2: cert-manager endpoints answer 503 CERT_MANAGER_NOT_INSTALLED in disabled mode. */
export function requireCertManager(ctx: AppContext): preHandlerAsyncHookHandler {
  return async () => {
    if (!ctx.certManager.current().installed) {
      throw new AppError(
        503,
        ErrorCode.CertManagerNotInstalled,
        'cert-manager is not installed in this cluster',
      );
    }
  };
}

/** FR-RBAC-1: requests for namespaces outside WATCH_NAMESPACES are rejected up front. */
export function assertNamespaceAllowed(ctx: AppContext, ns: string | undefined): void {
  if (ns && !ctx.kube.isNamespaceAllowed(ns)) {
    throw new AppError(
      403,
      ErrorCode.KubernetesError,
      `Namespace ${ns} is not managed by certdeck`,
    );
  }
}
