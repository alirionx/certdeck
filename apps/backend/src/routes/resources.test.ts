import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { testConfig, testContext } from '../testing/context.js';
import { ACME, CM, FakeKubeTransport, SECRETS } from '../testing/fake-kube.js';
import { certificate, certificateRequest, fixture, issuer, tlsSecret } from '../testing/objects.js';

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

function seed(): FakeKubeTransport {
  const f = new FakeKubeTransport();
  f.add(`${CM}/issuers`, issuer('ca', 'default', { ca: { secretName: 'root-ca' } }));
  f.add(
    `${CM}/clusterissuers`,
    issuer(
      'letsencrypt',
      undefined,
      {
        acme: {
          server: 'https://acme-staging-v02.api.letsencrypt.org/directory',
          email: 'ops@example.com',
          privateKeySecretRef: { name: 'le-key' },
          solvers: [
            { http01: { ingress: { ingressClassName: 'nginx' } } },
            { dns01: { cloudflare: {} } },
          ],
        },
      },
      'False',
    ),
  );
  f.add(`${CM}/certificates`, certificate('web', 'default'));
  f.add(
    `${CM}/certificates`,
    certificate('api', 'team-a', { ready: 'False', notAfter: '2026-12-01T00:00:00Z' }),
  );
  f.add(SECRETS, tlsSecret('web-tls', 'default'));
  f.add(SECRETS, tlsSecret('root-ca', 'default', { crt: fixture('test-root-ca.crt'), ca: '' }));
  return f;
}

async function start(f = seed(), env: NodeJS.ProcessEnv = {}) {
  const ctx = testContext({ config: testConfig(env) }, f);
  app = await buildApp(ctx);
  return { app, fake: f, ctx };
}

describe('certificates (FR-CERT-1, FR-CERT-2)', () => {
  it('lists summaries across namespaces with one list call (NFR-PERF-1)', async () => {
    const { app, fake } = await start();
    const res = await app.inject('/api/v1/certificates');
    expect(res.statusCode).toBe(200);
    const items = res.json().items;
    expect(items.map((c: { name: string }) => c.name).sort()).toEqual(['api', 'web']);
    expect(items.find((c: { name: string }) => c.name === 'api')).toMatchObject({
      namespace: 'team-a',
      ready: 'NotReady',
      readyReason: 'Failed',
      secretName: 'api-tls',
      issuerRef: { name: 'ca', kind: 'Issuer', group: 'cert-manager.io' },
      dnsNames: ['api.example'],
      notAfter: '2026-12-01T00:00:00Z',
    });
    expect(fake.calls.filter((c) => c.path.includes('secrets'))).toHaveLength(0);
  });

  it('filters by namespace', async () => {
    const { app } = await start();
    const res = await app.inject('/api/v1/certificates?namespace=team-a');
    expect(res.json().items.map((c: { name: string }) => c.name)).toEqual(['api']);
  });

  it('detail parses the secret chain without returning key material (FR-API-1)', async () => {
    const { app } = await start();
    const res = await app.inject('/api/v1/certificates/default/web');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.secret.found).toBe(true);
    expect(body.secret.certificates.chain.map((c: { commonName: string }) => c.commonName)).toEqual(
      ['web.test.example', 'certdeck TEST Intermediate CA'],
    );
    expect(body.secret.certificates.ca[0].commonName).toBe('certdeck TEST Root CA');
    expect(body.secret.certificates.hasPrivateKey).toBe(true);
    expect(res.body).not.toContain('PRIVATE KEY');
    expect(res.body).not.toContain(
      Buffer.from(fixture('test-leaf.key')).toString('base64').slice(0, 40),
    );
    expect(body.related[0]).toEqual({
      kind: 'Secret',
      name: 'web-tls',
      namespace: 'default',
      exists: true,
    });
    expect(body.related[1]).toMatchObject({
      kind: 'Issuer',
      name: 'ca',
      exists: true,
      ready: 'Ready',
    });
  });

  it('detail lists the owned certificate requests', async () => {
    const f = seed();
    const uid = f.getStored(`${CM}/certificates`, 'default', 'web')!.metadata.uid!;
    f.add(
      `${CM}/certificaterequests`,
      certificateRequest('web-1', 'default', {
        owner: { name: 'web', uid },
        approved: true,
        issued: true,
      }),
    );
    f.add(`${CM}/certificaterequests`, certificateRequest('other-1', 'default'));
    const { app } = await start(f);
    const related = (await app.inject('/api/v1/certificates/default/web')).json().related;
    expect(related.filter((r: { kind: string }) => r.kind === 'CertificateRequest')).toEqual([
      {
        kind: 'CertificateRequest',
        name: 'web-1',
        namespace: 'default',
        ready: 'Ready',
        detail: 'Approved',
      },
    ]);
  });

  it('reports a missing secret instead of failing', async () => {
    const f = seed();
    f.add(`${CM}/certificates`, certificate('fresh', 'default'));
    const { app } = await start(f);
    const body = (await app.inject('/api/v1/certificates/default/fresh')).json();
    expect(body.secret).toEqual({
      secretName: 'fresh-tls',
      secretNamespace: 'default',
      found: false,
    });
  });

  it('passes Kubernetes 404s through (FR-API-2)', async () => {
    const { app } = await start();
    const res = await app.inject('/api/v1/certificates/default/nope');
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('validates path params as DNS-1123 (NFR-SEC-3)', async () => {
    const { app } = await start();
    const res = await app.inject('/api/v1/certificates/Default/web');
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('VALIDATION_FAILED');
  });
});

describe('disabled mode (FR-CM-2)', () => {
  it('cert-manager endpoints answer 503 CERT_MANAGER_NOT_INSTALLED', async () => {
    const ctx = testContext({
      certManager: {
        current: () => ({ installed: false, missingResources: ['certificates.cert-manager.io'] }),
        recheck: async () => ({ installed: false, missingResources: [] }),
      },
    });
    app = await buildApp(ctx);
    for (const url of [
      '/api/v1/certificates',
      '/api/v1/dashboard',
      '/api/v1/clusterissuers',
      '/api/v1/acme/orders',
    ]) {
      const res = await app.inject(url);
      expect(res.statusCode, url).toBe(503);
      expect(res.json().code).toBe('CERT_MANAGER_NOT_INSTALLED');
    }
    expect((await app.inject('/api/v1/system/status')).statusCode).toBe(200);
    expect((await app.inject('/api/v1/namespaces')).statusCode).toBe(200);
  });
});

describe('namespace restriction (FR-RBAC-1)', () => {
  it('lists only allowed namespaces and rejects others', async () => {
    const { app, fake } = await start(seed(), { WATCH_NAMESPACES: 'team-a' });
    const list = await app.inject('/api/v1/certificates');
    expect(list.json().items.map((c: { name: string }) => c.name)).toEqual(['api']);
    expect(fake.calls.some((c) => c.path === `${CM}/certificates`)).toBe(false);
    expect(fake.calls.some((c) => c.path === `${CM}/namespaces/team-a/certificates`)).toBe(true);
    expect((await app.inject('/api/v1/certificates/default/web')).statusCode).toBe(403);
    expect((await app.inject('/api/v1/namespaces')).json().namespaces).toEqual([
      'cert-manager',
      'team-a',
    ]);
  });
});

describe('certificate requests (FR-CR-1, FR-CR-2)', () => {
  it('lists approval state and decodes the CSR and issued certificate', async () => {
    const f = seed();
    f.add(
      `${CM}/certificaterequests`,
      certificateRequest('web-1', 'default', { approved: true, issued: true }),
    );
    f.add(`${CM}/certificaterequests`, certificateRequest('web-2', 'default', { denied: true }));
    f.add(`${CM}/certificaterequests`, certificateRequest('web-3', 'default'));
    const { app } = await start(f);
    const list = (await app.inject('/api/v1/certificaterequests')).json().items;
    expect(
      Object.fromEntries(list.map((r: { name: string; approval: string }) => [r.name, r.approval])),
    ).toEqual({
      'web-1': 'Approved',
      'web-2': 'Denied',
      'web-3': 'Pending',
    });
    expect(list[0].username).toBe('system:serviceaccount:cert-manager:cert-manager');
    const detail = (await app.inject('/api/v1/certificaterequests/default/web-1')).json();
    expect(detail.csr.subject).toBe('CN=api.test.example');
    expect(detail.csr.sans.ip).toEqual(['192.168.1.10']);
    expect(detail.certificate[0].commonName).toBe('web.test.example');
    expect(detail.ca[0].isCA).toBe(true);
  });
});

describe('issuers (FR-ISS-1, FR-ISS-2)', () => {
  it('detects types and shows the CA certificate of CA issuers', async () => {
    const { app } = await start();
    const list = (await app.inject('/api/v1/issuers')).json().items;
    expect(list[0]).toMatchObject({
      name: 'ca',
      kind: 'Issuer',
      type: 'CA',
      ready: 'Ready',
      caSecretName: 'root-ca',
    });
    const detail = (await app.inject('/api/v1/issuers/default/ca')).json();
    expect(detail.caSecret.certificates.chain[0]).toMatchObject({
      commonName: 'certdeck TEST Root CA',
      isCA: true,
    });
    expect(detail.issuedCertificates.map((c: { name: string }) => c.name)).toEqual(['web']);
  });

  it('summarises ACME cluster issuers', async () => {
    const { app } = await start();
    const list = (await app.inject('/api/v1/clusterissuers')).json().items;
    expect(list[0]).toMatchObject({ kind: 'ClusterIssuer', type: 'ACME', ready: 'NotReady' });
    const detail = (await app.inject('/api/v1/clusterissuers/letsencrypt')).json();
    expect(detail.acme).toMatchObject({
      server: 'https://acme-staging-v02.api.letsencrypt.org/directory',
      email: 'ops@example.com',
      privateKeySecretName: 'le-key',
      solvers: ['HTTP-01 (Ingress nginx)', 'DNS-01 (cloudflare)'],
    });
  });
});

describe('ACME orders and challenges (FR-ACME-1)', () => {
  it('links orders, challenges and certificate requests', async () => {
    const f = seed();
    f.add(`${ACME}/orders`, {
      apiVersion: 'acme.cert-manager.io/v1',
      kind: 'Order',
      metadata: {
        name: 'web-1-123',
        namespace: 'default',
        uid: 'order-uid',
        ownerReferences: [
          {
            apiVersion: 'cert-manager.io/v1',
            kind: 'CertificateRequest',
            name: 'web-1',
            uid: 'cr',
          },
        ],
      },
      spec: {
        dnsNames: ['web.example'],
        issuerRef: { name: 'letsencrypt', kind: 'ClusterIssuer' },
      },
      status: { state: 'pending', url: 'https://acme/order/1' },
    });
    f.add(`${ACME}/challenges`, {
      apiVersion: 'acme.cert-manager.io/v1',
      kind: 'Challenge',
      metadata: {
        name: 'web-1-123-0',
        namespace: 'default',
        ownerReferences: [
          {
            apiVersion: 'acme.cert-manager.io/v1',
            kind: 'Order',
            name: 'web-1-123',
            uid: 'order-uid',
          },
        ],
      },
      spec: {
        dnsName: 'web.example',
        type: 'HTTP-01',
        url: 'https://acme/chall/1',
        solver: { http01: { ingress: { ingressClassName: 'nginx' } } },
      },
      status: {
        state: 'pending',
        presented: true,
        processing: true,
        reason: 'Waiting for HTTP-01 challenge propagation',
      },
    });
    const { app } = await start(f);
    const order = (await app.inject('/api/v1/acme/orders/default/web-1-123')).json();
    expect(order.summary).toMatchObject({
      state: 'pending',
      certificateRequest: 'web-1',
      dnsNames: ['web.example'],
    });
    expect(order.challenges[0]).toMatchObject({
      name: 'web-1-123-0',
      solver: 'HTTP-01 (Ingress nginx)',
      presented: true,
    });
    const ch = (await app.inject('/api/v1/acme/challenges/default/web-1-123-0')).json();
    expect(ch.related).toEqual([{ kind: 'Order', name: 'web-1-123', namespace: 'default' }]);
    expect((await app.inject('/api/v1/acme/challenges')).json().items).toHaveLength(1);
  });
});

describe('dashboard (FR-DASH-1..3)', () => {
  it('counts, expiring soon (incl. imported) and problems', async () => {
    const f = seed();
    f.add(`${CM}/certificaterequests`, certificateRequest('pending-1', 'default'));
    f.add(
      SECRETS,
      tlsSecret('imported-1', 'default', {
        labels: { 'certdeck.io/imported': 'true' },
        annotations: {
          'certdeck.io/not-after': new Date(Date.now() + 5 * 86_400_000).toISOString(),
          'certdeck.io/subject': 'CN=old',
        },
      }),
    );
    const { app } = await start(f);
    const d = (await app.inject('/api/v1/dashboard')).json();
    expect(d.certificates).toEqual({ total: 2, ready: 1, notReady: 1 });
    expect(d.issuers).toBe(1);
    expect(d.clusterIssuers).toBe(1);
    expect(d.pendingRequests).toBe(1);
    // api expires on 2026-12-01, imported-1 in five days; both are within 30 days.
    const now = Date.now();
    const expected = [
      { key: 'certificate:api', at: Date.parse('2026-12-01T00:00:00Z') },
      { key: 'imported:imported-1', at: now + 5 * 86_400_000 },
    ]
      .filter((e) => e.at <= now + 30 * 86_400_000)
      .sort((a, b) => a.at - b.at)
      .map((e) => e.key);
    expect(
      d.expiringSoon.map((e: { name: string; source: string }) => `${e.source}:${e.name}`),
    ).toEqual(expected);
    expect(
      d.problems.map((p: { kind: string; name: string }) => `${p.kind}/${p.name}`).sort(),
    ).toEqual(['Certificate/api', 'ClusterIssuer/letsencrypt']);
  });
});

describe('core endpoints', () => {
  it('secret list returns metadata only (FR-API-1)', async () => {
    const { app, fake } = await start();
    const res = await app.inject('/api/v1/secrets?namespace=default&type=kubernetes.io/tls');
    expect(res.statusCode).toBe(200);
    expect(res.json().items.map((s: { name: string }) => s.name)).toEqual(['root-ca', 'web-tls']);
    expect(res.body).not.toContain('tls.crt');
    const call = fake.calls.find((c) => c.path.endsWith('/secrets'));
    expect(call?.req.accept).toContain('PartialObjectMetadataList');
    expect(call?.req.query?.fieldSelector).toBe('type=kubernetes.io/tls');
  });

  it('events of an object, newest first', async () => {
    const f = seed();
    f.events = [
      {
        type: 'Normal',
        reason: 'Issuing',
        message: 'old',
        count: 1,
        lastTimestamp: '2026-11-01T00:00:00Z',
        involvedObject: { kind: 'Certificate', name: 'web' },
        metadata: {},
      },
      {
        type: 'Warning',
        reason: 'Failed',
        message: 'new',
        count: 2,
        lastTimestamp: '2026-11-02T00:00:00Z',
        involvedObject: { kind: 'Certificate', name: 'web' },
        metadata: {},
      },
      {
        type: 'Normal',
        reason: 'Other',
        message: 'x',
        involvedObject: { kind: 'Issuer', name: 'web' },
        metadata: {},
      },
    ];
    const { app } = await start(f);
    const res = await app.inject('/api/v1/events?kind=Certificate&namespace=default&name=web');
    expect(res.json().items.map((e: { message: string }) => e.message)).toEqual(['new', 'old']);
  });
});
