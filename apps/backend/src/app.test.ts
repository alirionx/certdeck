import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { testConfig, testContext } from './testing/context.js';

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('health (FR-HELM-3)', () => {
  it('liveness is always ok', async () => {
    app = await buildApp(testContext({ kubeReachable: async () => false }));
    expect((await app.inject('/healthz')).statusCode).toBe(200);
  });
  it('readiness follows the Kubernetes API, not cert-manager', async () => {
    app = await buildApp(testContext({ kubeReachable: async () => false }));
    expect((await app.inject('/readyz')).statusCode).toBe(503);
    await app.close();
    app = await buildApp(
      testContext({
        certManager: {
          current: () => ({ installed: false, missingResources: ['certificates'] }),
          recheck: async () => ({ installed: false, missingResources: [] }),
        },
      }),
    );
    expect((await app.inject('/readyz')).statusCode).toBe(200);
  });
});

describe('system status (FR-CM-3)', () => {
  it('returns mode, auth, cert-manager state and version', async () => {
    app = await buildApp(testContext());
    const res = await app.inject('/api/v1/system/status');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      mode: 'local',
      authEnabled: false,
      certManager: { installed: true, version: 'v1.21.3', missingResources: [] },
      appVersion: '0.0.0-dev',
      expiryWarningDays: 30,
      clusterResourceNamespace: 'cert-manager',
    });
  });

  it('recheck runs the detection', async () => {
    app = await buildApp(testContext());
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/system/recheck',
      headers: { 'x-requested-with': 'certdeck' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().certManager.checkedAt).toBe(new Date(0).toISOString());
  });
});

describe('CSRF guard (FR-AUTH-33)', () => {
  it('rejects mutating API requests without the header', async () => {
    app = await buildApp(testContext());
    const res = await app.inject({ method: 'POST', url: '/api/v1/system/recheck' });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({
      code: 'CSRF_HEADER_MISSING',
      message: 'Missing header X-Requested-With: certdeck',
    });
  });
  it('rejects a wrong header value', async () => {
    app = await buildApp(testContext());
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/system/recheck',
      headers: { 'x-requested-with': 'XMLHttpRequest' },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe('errors (FR-API-2)', () => {
  it('unknown API routes answer with the error shape', async () => {
    app = await buildApp(testContext());
    const res = await app.inject('/api/v1/nope');
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'NOT_FOUND' });
  });
  it('sets security headers (NFR-SEC-2)', async () => {
    app = await buildApp(testContext());
    const res = await app.inject('/healthz');
    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('API docs', () => {
  it('are off by default', async () => {
    app = await buildApp(testContext());
    expect((await app.inject('/api/docs')).statusCode).toBe(404);
  });
  it('are served when enabled', async () => {
    app = await buildApp(testContext({ config: testConfig({ API_DOCS_ENABLED: 'true' }) }));
    const res = await app.inject('/api/docs/json');
    expect(res.statusCode).toBe(200);
    expect(res.json().paths['/api/v1/system/status']).toBeDefined();
  });
});

describe('static SPA (FR-IMG-2)', () => {
  function staticDir(): string {
    const dir = mkdtempSync(join(tmpdir(), 'certdeck-static-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="app"></div>');
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'assets', 'app-abc.js'), 'console.log(1)');
    return dir;
  }

  it('serves assets and falls back to index.html for client routes', async () => {
    app = await buildApp(testContext({ config: testConfig({ STATIC_DIR: staticDir() }) }));
    const asset = await app.inject('/assets/app-abc.js');
    expect(asset.statusCode).toBe(200);
    expect(asset.headers['cache-control']).toContain('immutable');
    const route = await app.inject('/certificates/default/web');
    expect(route.statusCode).toBe(200);
    expect(route.body).toContain('id="app"');
    expect(route.headers['cache-control']).toBe('no-cache');
  });

  it('keeps JSON 404s for the API and missing assets', async () => {
    app = await buildApp(testContext({ config: testConfig({ STATIC_DIR: staticDir() }) }));
    const api = await app.inject('/api/v1/unknown');
    expect(api.statusCode).toBe(404);
    expect(api.json().code).toBe('NOT_FOUND');
    expect((await app.inject('/assets/old-hash.js')).statusCode).toBe(404);
  });
});
