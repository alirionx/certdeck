import { describe, expect, it } from 'vitest';
import {
  ApiErrorBodySchema,
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
  ErrorCode,
  LABELS,
  SystemStatusSchema,
} from './index.js';

describe('API contracts', () => {
  it('error shape (FR-API-2)', () => {
    expect(
      ApiErrorBodySchema.parse({ code: ErrorCode.CertManagerNotInstalled, message: 'x' }),
    ).toEqual({ code: 'CERT_MANAGER_NOT_INSTALLED', message: 'x' });
    expect(ApiErrorBodySchema.safeParse({ message: 'x' }).success).toBe(false);
  });

  it('system status (FR-CM-3)', () => {
    const status = {
      mode: 'in-cluster',
      authEnabled: true,
      certManager: { installed: false, missingResources: ['certificates'] },
      appVersion: '0.1.0',
      expiryWarningDays: 30,
      clusterResourceNamespace: 'cert-manager',
    };
    expect(SystemStatusSchema.parse(status)).toEqual(status);
    expect(SystemStatusSchema.safeParse({ ...status, mode: 'remote' }).success).toBe(false);
  });

  it('constants', () => {
    expect(`${CSRF_HEADER}: ${CSRF_HEADER_VALUE}`).toBe('X-Requested-With: certdeck');
    expect(LABELS.managedBy).toBe('app.kubernetes.io/managed-by');
  });
});
