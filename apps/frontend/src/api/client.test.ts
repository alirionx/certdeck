import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { api, ApiError, onCertManagerMissing, onUnauthorized, request } from './client.js';

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(
    async () =>
      new Response(typeof body === 'string' ? body : JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe('api client', () => {
  it('sends the CSRF header on mutating requests only (FR-AUTH-33)', async () => {
    const fetch = mockFetch(200, {});
    await request('GET', 'system/status');
    await request('POST', 'system/recheck', { a: 1 });
    const [getUrl, getInit] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    const [, postInit] = fetch.mock.calls[1] as unknown as [string, RequestInit];
    expect(getUrl).toBe('/api/v1/system/status');
    expect((getInit.headers as Record<string, string>)['X-Requested-With']).toBeUndefined();
    expect((postInit.headers as Record<string, string>)['X-Requested-With']).toBe('certdeck');
    expect(postInit.body).toBe('{"a":1}');
  });

  it('validates responses with the shared schema', async () => {
    mockFetch(200, { n: 'x' });
    await expect(api('GET', 'x', z.object({ n: z.number() }))).rejects.toThrow();
  });

  it('turns error bodies into ApiError (FR-API-2)', async () => {
    mockFetch(409, { code: 'CONFLICT', message: 'exists', details: { reason: 'AlreadyExists' } });
    const err = await request('GET', 'x').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: 'CONFLICT', message: 'exists' });
  });

  it('calls the 401 and disabled-mode handlers', async () => {
    const unauthorized = vi.fn();
    const missing = vi.fn();
    onUnauthorized(unauthorized);
    onCertManagerMissing(missing);
    mockFetch(401, { code: 'UNAUTHORIZED', message: 'no session' });
    await request('GET', 'certificates').catch(() => undefined);
    expect(unauthorized).toHaveBeenCalledOnce();
    mockFetch(401, { code: 'UNAUTHORIZED', message: 'bad login' });
    await request('POST', 'auth/login', {}).catch(() => undefined);
    expect(unauthorized).toHaveBeenCalledOnce();
    mockFetch(503, { code: 'CERT_MANAGER_NOT_INSTALLED', message: 'missing' });
    await request('GET', 'certificates').catch(() => undefined);
    expect(missing).toHaveBeenCalledOnce();
  });
});
