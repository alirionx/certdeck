import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { FakeKubeTransport } from '../testing/fake-kube.js';
import { CertManagerDiscovery } from './cert-manager.js';
import { Kube } from './kube.js';

const log = pino({ level: 'silent' });

describe('cert-manager discovery (FR-CM-1, FR-CM-2)', () => {
  it('detects an installed cert-manager with its version', async () => {
    const d = new CertManagerDiscovery(new Kube(new FakeKubeTransport()), {
      namespace: 'cert-manager',
      intervalMs: 60_000,
      log,
    });
    const s = await d.recheck();
    expect(s).toMatchObject({ installed: true, version: 'v1.21.3', missingResources: [] });
    expect(d.current()).toBe(s);
  });

  it('reports missing groups and resources, then recovers without restart', async () => {
    const fake = new FakeKubeTransport();
    fake.served.delete('acme.cert-manager.io/v1');
    fake.served.set('cert-manager.io/v1', ['certificates']);
    const d = new CertManagerDiscovery(new Kube(fake), {
      namespace: 'cert-manager',
      intervalMs: 60_000,
      log,
    });
    const missing = await d.recheck();
    expect(missing.installed).toBe(false);
    expect(missing.missingResources).toEqual([
      'certificaterequests.cert-manager.io',
      'issuers.cert-manager.io',
      'clusterissuers.cert-manager.io',
      'orders.acme.cert-manager.io',
      'challenges.acme.cert-manager.io',
    ]);
    const healthy = new FakeKubeTransport();
    fake.served = healthy.served;
    expect((await d.recheck()).installed).toBe(true);
  });

  it('keeps the last state when the API server is unreachable', async () => {
    const fake = new FakeKubeTransport();
    const d = new CertManagerDiscovery(new Kube(fake), {
      namespace: 'cert-manager',
      intervalMs: 60_000,
      log,
    });
    await d.recheck();
    fake.failNext = { error: Object.assign(new Error('down'), { code: 'ECONNREFUSED' }) };
    expect((await d.recheck()).installed).toBe(true);
  });

  it('shares one discovery run between concurrent re-checks and starts a timer', async () => {
    const fake = new FakeKubeTransport();
    const d = new CertManagerDiscovery(new Kube(fake), {
      namespace: 'cert-manager',
      intervalMs: 60_000,
      log,
    });
    await Promise.all([d.start(), d.recheck(), d.recheck()]);
    d.stop();
    expect(fake.calls.filter((c) => c.path === '/apis/cert-manager.io/v1')).toHaveLength(1);
  });
});
