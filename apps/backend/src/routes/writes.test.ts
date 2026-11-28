import { ApiException } from '@kubernetes/client-node';
import { afterEach, describe, expect, it } from 'vitest';
import { buildCertificate, buildIssuer } from '@certdeck/shared';
import { buildApp } from '../app.js';
import { testContext } from '../testing/context.js';
import { ACME, CM, FakeKubeTransport, SECRETS } from '../testing/fake-kube.js';
import { certificate, certificateRequest, issuer, tlsSecret } from '../testing/objects.js';

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});
const H = { 'x-requested-with': 'certdeck' };

async function start(f = new FakeKubeTransport()) {
  f.add(`${CM}/issuers`, issuer('ca', 'default', { ca: { secretName: 'root-ca' } }));
  app = await buildApp(testContext({}, f));
  return { app, fake: f };
}

const certObj = () =>
  buildCertificate({
    name: 'shop',
    namespace: 'default',
    secretName: 'shop-tls',
    issuerRef: { name: 'ca', kind: 'Issuer', group: 'cert-manager.io' },
    dnsNames: ['shop.example'],
  });

describe('certificate writes (FR-CERT-3, FR-CERT-4, FR-CERT-6)', () => {
  it('creates, with dry-run first if asked', async () => {
    const { app, fake } = await start();
    const dry = await app.inject({
      method: 'POST',
      url: '/api/v1/certificates?dryRun=true',
      headers: H,
      payload: certObj(),
    });
    expect(dry.statusCode).toBe(201);
    expect(fake.getStored(`${CM}/certificates`, 'default', 'shop')).toBeUndefined();
    expect(fake.calls.at(-1)?.req.query?.dryRun).toBe('All');
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/certificates',
      headers: H,
      payload: certObj(),
    });
    expect(res.statusCode).toBe(201);
    expect(fake.getStored(`${CM}/certificates`, 'default', 'shop')?.spec).toMatchObject({
      secretName: 'shop-tls',
    });
  });

  it('rejects wrong kinds, bad names and status writes', async () => {
    const { app } = await start();
    const wrongKind = { ...certObj(), kind: 'Issuer' };
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/certificates',
          headers: H,
          payload: wrongKind,
        })
      ).statusCode,
    ).toBe(400);
    const badName = { ...certObj(), metadata: { name: 'Shop', namespace: 'default' } };
    const r = await app.inject({
      method: 'POST',
      url: '/api/v1/certificates',
      headers: H,
      payload: badName,
    });
    expect(r.statusCode).toBe(400);
    expect(r.json().message).toMatch(/DNS-1123/);
  });

  it('passes admission webhook errors through (FR-GEN-7)', async () => {
    const { app, fake } = await start();
    fake.failNext = {
      method: 'POST',
      error: new ApiException(
        400,
        'x',
        JSON.stringify({
          message:
            'admission webhook "webhook.cert-manager.io" denied the request: spec.dnsNames: invalid',
        }),
        {},
      ),
    };
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/certificates',
      headers: H,
      payload: certObj(),
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('admission webhook');
  });

  it('updates via PUT with matching path and conflicts on stale resourceVersion', async () => {
    const f = new FakeKubeTransport();
    f.add(`${CM}/certificates`, certificate('web', 'default'));
    const { app } = await start(f);
    const current = f.getStored(`${CM}/certificates`, 'default', 'web')!;
    const ok = await app.inject({
      method: 'PUT',
      url: '/api/v1/certificates/default/web',
      headers: H,
      payload: { ...current, spec: { ...(current.spec as object), duration: '720h' } },
    });
    expect(ok.statusCode).toBe(200);
    expect(
      (f.getStored(`${CM}/certificates`, 'default', 'web')!.spec as { duration: string }).duration,
    ).toBe('720h');
    const stale = await app.inject({
      method: 'PUT',
      url: '/api/v1/certificates/default/web',
      headers: H,
      payload: current,
    });
    expect(stale.statusCode).toBe(409);
    const mismatch = await app.inject({
      method: 'PUT',
      url: '/api/v1/certificates/default/other',
      headers: H,
      payload: current,
    });
    expect(mismatch.statusCode).toBe(400);
  });

  it('deletes and optionally removes the secret', async () => {
    const f = new FakeKubeTransport();
    f.add(`${CM}/certificates`, certificate('web', 'default'));
    f.add(`${CM}/certificates`, certificate('api', 'default'));
    f.add(SECRETS, tlsSecret('web-tls', 'default'));
    f.add(SECRETS, tlsSecret('api-tls', 'default'));
    const { app } = await start(f);
    await app.inject({ method: 'DELETE', url: '/api/v1/certificates/default/web', headers: H });
    expect(f.getStored(SECRETS, 'default', 'web-tls')).toBeDefined();
    await app.inject({
      method: 'DELETE',
      url: '/api/v1/certificates/default/api?deleteSecret=true',
      headers: H,
    });
    expect(f.getStored(SECRETS, 'default', 'api-tls')).toBeUndefined();
    expect(f.getStored(`${CM}/certificates`, 'default', 'api')).toBeUndefined();
  });
});

describe('renew (FR-CERT-5)', () => {
  it('sets the Issuing condition via the status subresource', async () => {
    const f = new FakeKubeTransport();
    f.add(`${CM}/certificates`, certificate('web', 'default'));
    const { app } = await start(f);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/certificates/default/web/renew',
      headers: H,
    });
    expect(res.statusCode).toBe(200);
    const call = f.calls.find((c) => c.method === 'PATCH');
    expect(call?.path).toBe(`${CM}/namespaces/default/certificates/web/status`);
    expect(call?.req.contentType).toBe('application/merge-patch+json');
    const conds = (
      f.getStored(`${CM}/certificates`, 'default', 'web')!.status as {
        conditions: { type: string; reason?: string }[];
      }
    ).conditions;
    expect(conds.map((c) => c.type)).toEqual(['Ready', 'Issuing']);
    expect(conds[1]?.reason).toBe('ManuallyTriggered');
    const again = await app.inject({
      method: 'POST',
      url: '/api/v1/certificates/default/web/renew',
      headers: H,
    });
    expect(again.statusCode).toBe(409);
  });
});

describe('approve / deny (FR-CR-3)', () => {
  it('requires reason and message and sets the condition once', async () => {
    const f = new FakeKubeTransport();
    f.add(`${CM}/certificaterequests`, certificateRequest('req', 'default'));
    const { app } = await start(f);
    const missing = await app.inject({
      method: 'POST',
      url: '/api/v1/certificaterequests/default/req/approve',
      headers: H,
      payload: { reason: '', message: '' },
    });
    expect(missing.statusCode).toBe(400);
    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/certificaterequests/default/req/approve',
      headers: H,
      payload: { reason: 'ApprovedByAdmin', message: 'looks fine' },
    });
    expect(ok.statusCode).toBe(200);
    const conds = (
      f.getStored(`${CM}/certificaterequests`, 'default', 'req')!.status as {
        conditions: { type: string; reason?: string }[];
      }
    ).conditions;
    expect(conds.find((c) => c.type === 'Approved')?.reason).toBe('ApprovedByAdmin');
    const deny = await app.inject({
      method: 'POST',
      url: '/api/v1/certificaterequests/default/req/deny',
      headers: H,
      payload: { reason: 'Nope', message: 'too late' },
    });
    expect(deny.statusCode).toBe(409);
  });

  it('deletes requests, orders and challenges (FR-CR-4, FR-ACME-2)', async () => {
    const f = new FakeKubeTransport();
    f.add(`${CM}/certificaterequests`, certificateRequest('req', 'default'));
    f.add(`${ACME}/orders`, {
      apiVersion: 'acme.cert-manager.io/v1',
      kind: 'Order',
      metadata: { name: 'o', namespace: 'default' },
    });
    const { app } = await start(f);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/api/v1/certificaterequests/default/req',
          headers: H,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'DELETE', url: '/api/v1/acme/orders/default/o', headers: H }))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/api/v1/acme/challenges/default/none',
          headers: H,
        })
      ).statusCode,
    ).toBe(404);
  });
});

describe('issuer writes (FR-ISS-3)', () => {
  it('creates a ClusterIssuer and refuses a namespace on it', async () => {
    const { app, fake } = await start();
    const ci = buildIssuer({ type: 'SelfSigned', kind: 'ClusterIssuer', name: 'selfsigned' });
    expect(
      (await app.inject({ method: 'POST', url: '/api/v1/clusterissuers', headers: H, payload: ci }))
        .statusCode,
    ).toBe(201);
    expect(fake.getStored(`${CM}/clusterissuers`, undefined, 'selfsigned')).toBeDefined();
    const bad = { ...ci, metadata: { name: 'x', namespace: 'default' } };
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/clusterissuers',
          headers: H,
          payload: bad,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await app.inject({ method: 'DELETE', url: '/api/v1/clusterissuers/selfsigned', headers: H }))
        .statusCode,
    ).toBe(200);
  });

  it('updates and deletes namespaced issuers', async () => {
    const { app, fake } = await start();
    const current = fake.getStored(`${CM}/issuers`, 'default', 'ca')!;
    const res = await app.inject({
      method: 'PUT',
      url: '/api/v1/issuers/default/ca',
      headers: H,
      payload: { ...current, spec: { ca: { secretName: 'other' } } },
    });
    expect(res.statusCode).toBe(200);
    expect(
      (await app.inject({ method: 'DELETE', url: '/api/v1/issuers/default/ca', headers: H }))
        .statusCode,
    ).toBe(200);
  });
});

describe('YAML apply (FR-GEN-3, FR-GEN-4)', () => {
  const yaml = `apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: selfsigned
spec:
  selfSigned: {}
---
apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: shop
  namespace: default
spec:
  secretName: shop-tls
  dnsNames: [shop.example]
  issuerRef: { name: selfsigned, kind: ClusterIssuer }
---
`;
  it('validates every document with dry-run before writing', async () => {
    const { app, fake } = await start();
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/yaml/apply',
      headers: H,
      payload: { yaml, dryRun: false },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().results).toEqual([
      { kind: 'ClusterIssuer', name: 'selfsigned', action: 'created' },
      { kind: 'Certificate', name: 'shop', namespace: 'default', action: 'created' },
    ]);
    const posts = fake.calls.filter((c) => c.method === 'POST');
    expect(posts.map((c) => c.req.query?.dryRun ?? 'real')).toEqual(['All', 'All', 'real', 'real']);
  });

  it('writes nothing when one document fails validation', async () => {
    const { app, fake } = await start();
    fake.failNext = {
      method: 'POST',
      pathIncludes: '/certificates',
      error: new ApiException(
        422,
        'x',
        JSON.stringify({ message: 'spec.secretName: Required value' }),
        {},
      ),
    };
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/yaml/apply',
      headers: H,
      payload: { yaml },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().message).toBe('Certificate shop: spec.secretName: Required value');
    expect(res.json().details.document).toBe(2);
    expect(fake.getStored(`${CM}/clusterissuers`, undefined, 'selfsigned')).toBeUndefined();
  });

  it('rejects other kinds, broken YAML and multi-doc replace', async () => {
    const { app } = await start();
    const secret = 'apiVersion: v1\nkind: Secret\nmetadata: { name: x, namespace: default }\n';
    const r1 = await app.inject({
      method: 'POST',
      url: '/api/v1/yaml/apply',
      headers: H,
      payload: { yaml: secret },
    });
    expect(r1.statusCode).toBe(400);
    expect(r1.json().message).toMatch(/not supported/);
    const r2 = await app.inject({
      method: 'POST',
      url: '/api/v1/yaml/apply',
      headers: H,
      payload: { yaml: 'a: [' },
    });
    expect(r2.statusCode).toBe(400);
    const r3 = await app.inject({
      method: 'POST',
      url: '/api/v1/yaml/apply',
      headers: H,
      payload: { yaml, mode: 'replace' },
    });
    expect(r3.statusCode).toBe(400);
    const r4 = await app.inject({
      method: 'POST',
      url: '/api/v1/yaml/apply',
      headers: H,
      payload: { yaml: '---\n' },
    });
    expect(r4.json().message).toMatch(/no objects/);
  });

  it('replaces a single object (Edit YAML)', async () => {
    const { app, fake } = await start();
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/yaml/apply',
      headers: H,
      payload: {
        mode: 'replace',
        yaml: 'apiVersion: cert-manager.io/v1\nkind: Issuer\nmetadata: { name: ca, namespace: default }\nspec: { selfSigned: {} }\n',
      },
    });
    expect(res.statusCode).toBe(200);
    expect(fake.getStored(`${CM}/issuers`, 'default', 'ca')!.spec).toEqual({ selfSigned: {} });
  });
});

describe('create secret (FR-ISS-3)', () => {
  it('stores data but returns only names and keys (FR-API-1)', async () => {
    const { app, fake } = await start();
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/secrets',
      headers: H,
      payload: {
        namespace: 'cert-manager',
        name: 'cf-token',
        data: { 'api-token': 's3cr3t-value' },
      },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      name: 'cf-token',
      namespace: 'cert-manager',
      type: 'Opaque',
      keys: ['api-token'],
    });
    expect(res.body).not.toContain('s3cr3t');
    expect(
      (fake.getStored(SECRETS, 'cert-manager', 'cf-token')!.data as Record<string, string>)[
        'api-token'
      ],
    ).toBe(Buffer.from('s3cr3t-value').toString('base64'));
    const again = await app.inject({
      method: 'POST',
      url: '/api/v1/secrets',
      headers: H,
      payload: { namespace: 'cert-manager', name: 'cf-token', data: { a: 'b' } },
    });
    expect(again.statusCode).toBe(409);
  });
});
