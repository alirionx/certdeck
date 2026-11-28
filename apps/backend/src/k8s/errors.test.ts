import { ApiException } from '@kubernetes/client-node';
import { describe, expect, it } from 'vitest';
import { toErrorResponse } from '../http/errors.js';
import { isConflict, isNotFound, mapKubernetesError } from './errors.js';

const status = (code: number, reason: string, message: string, extra: object = {}) =>
  new ApiException(
    code,
    `HTTP-Code: ${code}`,
    JSON.stringify({ kind: 'Status', reason, message, ...extra }),
    {},
  );

describe('Kubernetes error mapping (FR-API-2, FR-GEN-7)', () => {
  it('passes the API server message and status through', () => {
    const err = mapKubernetesError(
      status(400, 'BadRequest', 'admission webhook "webhook.cert-manager.io" denied the request', {
        details: { causes: [{ field: 'spec.issuerRef', message: 'required' }] },
      }),
    );
    expect(err?.statusCode).toBe(400);
    expect(err?.code).toBe('VALIDATION_FAILED');
    expect(err?.message).toContain('admission webhook');
    expect(err?.details).toEqual({
      reason: 'BadRequest',
      causes: [{ field: 'spec.issuerRef', message: 'required' }],
    });
  });

  it('maps not found and conflicts', () => {
    expect(mapKubernetesError(status(404, 'NotFound', 'x not found'))?.code).toBe('NOT_FOUND');
    expect(mapKubernetesError(status(409, 'AlreadyExists', 'exists'))?.code).toBe('CONFLICT');
    expect(mapKubernetesError(status(403, 'Forbidden', 'nope'))?.code).toBe('KUBERNETES_ERROR');
    expect(isNotFound(status(404, 'NotFound', ''))).toBe(true);
    expect(isConflict(status(409, 'Conflict', ''))).toBe(true);
  });

  it('handles non-JSON bodies', () => {
    const err = mapKubernetesError(new ApiException(500, 'x', 'upstream broke', {}));
    expect(err?.message).toBe('upstream broke');
  });

  it('maps network errors to 502', () => {
    const net = Object.assign(new TypeError('fetch failed'), {
      cause: Object.assign(new Error('connect'), { code: 'ECONNREFUSED' }),
    });
    const res = toErrorResponse(net);
    expect(res.status).toBe(502);
    expect(res.body.code).toBe('KUBERNETES_UNREACHABLE');
  });

  it('hides unknown errors behind a generic 500', () => {
    const res = toErrorResponse(new Error('secret detail'));
    expect(res).toEqual({
      status: 500,
      body: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
    });
  });
});
