import { afterEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { buildCaObjects } from '@certdeck/shared';
import { buildApp } from '../app.js';
import { testContext } from '../testing/context.js';
import { CM, FakeKubeTransport, SECRETS } from '../testing/fake-kube.js';
import { certificate, fixture, issuer, tlsSecret } from '../testing/objects.js';

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});
const H = { 'x-requested-with': 'certdeck' };

async function start(f = new FakeKubeTransport()) {
  app = await buildApp(testContext({}, f));
  return { app, fake: f };
}

const yamlOf = (objs: unknown[]) => objs.map((o) => stringify(o)).join('---\n');

describe('CA wizard (FR-CA-1..4)', () => {
  const rootCluster = buildCaObjects(
    { scope: 'cluster', type: 'root', name: 'corp', commonName: 'Corp Root CA' },
    'cert-manager',
  );

  it('creates the object set and reuses the shared bootstrap ClusterIssuer', async () => {
    const { app, fake } = await start();
    const r1 = await app.inject({
      method: 'POST',
      url: '/api/v1/cas',
      headers: H,
      payload: { name: 'corp', yaml: yamlOf(rootCluster.objects) },
    });
    expect(r1.statusCode).toBe(200);
    expect(r1.json()).toEqual({
      dryRun: false,
      created: [
        { kind: 'ClusterIssuer', name: 'certdeck-selfsigned' },
        { kind: 'Certificate', name: 'corp-ca', namespace: 'cert-manager' },
        { kind: 'ClusterIssuer', name: 'corp' },
      ],
      reused: [],
    });
    const second = buildCaObjects(
      { scope: 'cluster', type: 'root', name: 'lab', commonName: 'Lab' },
      'cert-manager',
    );
    const r2 = await app.inject({
      method: 'POST',
      url: '/api/v1/cas',
      headers: H,
      payload: { name: 'lab', yaml: yamlOf(second.objects) },
    });
    expect(r2.json().reused).toEqual([{ kind: 'ClusterIssuer', name: 'certdeck-selfsigned' }]);
    expect(r2.json().created).toHaveLength(2);
    expect(fake.getStored(`${CM}/certificates`, 'cert-manager', 'corp-ca')?.spec).toMatchObject({
      isCA: true,
      secretName: 'corp-ca',
    });
  });

  it('dry-run writes nothing; existing objects fail before any write', async () => {
    const { app, fake } = await start();
    const dry = await app.inject({
      method: 'POST',
      url: '/api/v1/cas',
      headers: H,
      payload: { name: 'corp', yaml: yamlOf(rootCluster.objects), dryRun: true },
    });
    expect(dry.json().created).toHaveLength(3);
    expect(fake.getStored(`${CM}/clusterissuers`, undefined, 'corp')).toBeUndefined();
    fake.add(`${CM}/clusterissuers`, issuer('corp', undefined, { ca: { secretName: 'x' } }));
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/cas',
      headers: H,
      payload: { name: 'corp', yaml: yamlOf(rootCluster.objects) },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().message).toMatch(/ClusterIssuer corp/);
    expect(fake.getStored(`${CM}/certificates`, 'cert-manager', 'corp-ca')).toBeUndefined();
  });

  it('rejects other kinds in the reviewed YAML', async () => {
    const { app } = await start();
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/cas',
      headers: H,
      payload: {
        name: 'x',
        yaml: 'apiVersion: v1\nkind: Secret\nmetadata: {name: x, namespace: default}\n',
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it('lists CA groups and shows root, intermediate and issued certificates', async () => {
    const f = new FakeKubeTransport();
    const labels = (ca: string) => ({
      'app.kubernetes.io/managed-by': 'certdeck',
      'certdeck.io/ca': ca,
    });
    f.add(`${CM}/clusterissuers`, {
      ...issuer('corp', undefined, { ca: { secretName: 'corp-ca' } }),
      metadata: { name: 'corp', labels: labels('corp') },
    });
    f.add(`${CM}/clusterissuers`, issuer('certdeck-selfsigned', undefined, { selfSigned: {} }));
    f.add(
      `${CM}/certificates`,
      certificate('corp-ca', 'cert-manager', {
        isCA: true,
        secretName: 'corp-ca',
        issuer: { name: 'certdeck-selfsigned', kind: 'ClusterIssuer' },
        labels: labels('corp'),
      }),
    );
    f.add(`${CM}/issuers`, {
      ...issuer('team', 'team-a', { ca: { secretName: 'team-ca' } }),
      metadata: { name: 'team', namespace: 'team-a', labels: labels('team') },
    });
    f.add(
      `${CM}/certificates`,
      certificate('team-ca', 'team-a', {
        isCA: true,
        secretName: 'team-ca',
        issuer: { name: 'corp', kind: 'ClusterIssuer' },
        labels: labels('team'),
      }),
    );
    f.add(
      `${CM}/certificates`,
      certificate('web', 'default', { issuer: { name: 'corp', kind: 'ClusterIssuer' } }),
    );
    f.add(
      SECRETS,
      tlsSecret('corp-ca', 'cert-manager', {
        crt: fixture('test-root-ca.crt'),
        ca: fixture('test-root-ca.crt'),
      }),
    );
    const { app } = await start(f);
    const list = (await app.inject('/api/v1/cas')).json().items;
    expect(
      list
        .map((c: { scope: string; name: string; type: string }) => `${c.scope}/${c.name}:${c.type}`)
        .sort(),
    ).toEqual(['cluster/corp:root', 'team-a/team:intermediate']);
    expect(list.find((c: { name: string }) => c.name === 'team').parent).toEqual({
      kind: 'ClusterIssuer',
      name: 'corp',
    });
    const d = (await app.inject('/api/v1/cas/cluster/corp')).json();
    expect(d.bootstrapIssuer.name).toBe('certdeck-selfsigned');
    expect(d.caSecret.certificates.chain[0].isCA).toBe(true);
    expect(d.issuedCertificates.map((c: { name: string }) => c.name).sort()).toEqual([
      'team-ca',
      'web',
    ]);
    expect((await app.inject('/api/v1/cas/cluster/nope')).statusCode).toBe(404);
  });
});

/** Builds a multipart body as browsers send it. */
function multipart(fields: Record<string, string>, files: Record<string, string> = {}) {
  const boundary = '----certdeck-test';
  const parts = [
    ...Object.entries(fields).map(
      ([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`,
    ),
    ...Object.entries(files).map(
      ([k, v]) =>
        `--${boundary}\r\nContent-Disposition: form-data; name="${k}"; filename="${k}.pem"\r\nContent-Type: application/x-pem-file\r\n\r\n${v}\r\n`,
    ),
  ];
  return {
    payload: parts.join('') + `--${boundary}--\r\n`,
    headers: { ...H, 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

describe('import (FR-IMP-1..5)', () => {
  it('analyses a CA import, then writes secret and ClusterIssuer in one flow (§15)', async () => {
    const { app, fake } = await start();
    const fields = {
      namespace: 'cert-manager',
      name: 'ext-ca',
      issuerKind: 'ClusterIssuer',
      issuerName: 'ext-ca',
    };
    const files = {
      certificate: fixture('test-int-ca.crt'),
      chain: fixture('test-root-ca.crt'),
      privateKey: fixture('test-int-ca.key'),
    };
    const dry = await app.inject({
      method: 'POST',
      url: '/api/v1/import/ca',
      ...multipart({ ...fields, dryRun: 'true' }, files),
    });
    expect(dry.statusCode).toBe(200);
    expect(dry.json()).toMatchObject({
      dryRun: true,
      hasPrivateKey: true,
      keyMatches: true,
      warnings: [],
      unconfirmed: [],
      secret: { written: false },
    });
    expect(dry.body).not.toContain('PRIVATE KEY');
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/import/ca',
      ...multipart(fields, files),
    });
    expect(res.json()).toMatchObject({
      secret: { written: true, type: 'kubernetes.io/tls' },
      issuer: { kind: 'ClusterIssuer', name: 'ext-ca', written: true },
    });
    const secret = fake.getStored(SECRETS, 'cert-manager', 'ext-ca')!;
    expect(secret.metadata.labels).toMatchObject({
      'certdeck.io/imported': 'true',
      'app.kubernetes.io/managed-by': 'certdeck',
      'certdeck.io/ca': 'ext-ca',
    });
    expect(secret.metadata.annotations).toMatchObject({
      'certdeck.io/is-ca': 'true',
      'certdeck.io/has-key': 'true',
    });
    expect(secret.metadata.annotations?.['certdeck.io/subject']).toContain('Intermediate CA');
    expect(fake.getStored(`${CM}/clusterissuers`, undefined, 'ext-ca')?.spec).toEqual({
      ca: { secretName: 'ext-ca' },
    });
  });

  it('needs confirmation for non-CA certificates and existing secrets (FR-IMP-5)', async () => {
    const f = new FakeKubeTransport();
    f.add(SECRETS, tlsSecret('web', 'default'));
    const { app } = await start(f);
    const files = { certificate: fixture('test-leaf.crt'), privateKey: fixture('test-leaf.key') };
    const r1 = await app.inject({
      method: 'POST',
      url: '/api/v1/import/ca',
      ...multipart({ namespace: 'default', name: 'web' }, files),
    });
    expect(r1.json().unconfirmed).toEqual(['NOT_A_CA', 'SECRET_EXISTS']);
    expect(r1.json().secret.written).toBe(false);
    const r2 = await app.inject({
      method: 'POST',
      url: '/api/v1/import/ca',
      ...multipart({ namespace: 'default', name: 'web', confirm: 'NOT_A_CA,SECRET_EXISTS' }, files),
    });
    expect(r2.json().secret.written).toBe(true);
  });

  it('imports a certificate without key as Opaque trust secret', async () => {
    const { app, fake } = await start();
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/import/certificate',
      ...multipart(
        { namespace: 'default', name: 'trust' },
        { certificate: fixture('test-root-ca.crt') },
      ),
    });
    expect(res.json().secret).toMatchObject({ type: 'Opaque', written: true });
    expect(Object.keys(fake.getStored(SECRETS, 'default', 'trust')!.data as object)).toEqual([
      'ca.crt',
    ]);
  });

  it('accepts pasted text fields and rejects mismatching keys and bad requests', async () => {
    const { app } = await start();
    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/import/certificate',
      ...multipart({
        namespace: 'default',
        name: 'pasted',
        certificate: fixture('test-leaf.crt'),
        privateKey: fixture('test-leaf.key'),
        dryRun: 'true',
      }),
    });
    expect(ok.statusCode).toBe(200);
    const bad = await app.inject({
      method: 'POST',
      url: '/api/v1/import/certificate',
      ...multipart(
        { namespace: 'default', name: 'x' },
        { certificate: fixture('test-leaf.crt'), privateKey: fixture('test-root-ca.key') },
      ),
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().message).toMatch(/does not match/);
    const wrongNs = await app.inject({
      method: 'POST',
      url: '/api/v1/import/ca',
      ...multipart(
        { namespace: 'default', name: 'x', issuerKind: 'ClusterIssuer' },
        { certificate: fixture('test-root-ca.crt'), privateKey: fixture('test-root-ca.key') },
      ),
    });
    expect(wrongNs.statusCode).toBe(400);
    expect(wrongNs.json().message).toMatch(/cluster resource namespace/);
    const json = await app.inject({
      method: 'POST',
      url: '/api/v1/import/ca',
      headers: H,
      payload: { a: 1 },
    });
    expect(json.statusCode).toBe(400);
  });
});

describe('imported certificates (FR-IMP-4)', () => {
  it('lists from annotations, shows details, exports and deletes', async () => {
    const f = new FakeKubeTransport();
    f.add(
      SECRETS,
      tlsSecret('imp', 'default', {
        labels: { 'certdeck.io/imported': 'true' },
        annotations: {
          'certdeck.io/subject': 'CN=web',
          'certdeck.io/not-after': '2027-01-01T00:00:00Z',
          'certdeck.io/is-ca': 'false',
          'certdeck.io/has-key': 'true',
        },
      }),
    );
    f.add(SECRETS, tlsSecret('other', 'default'));
    const { app } = await start(f);
    const list = (await app.inject('/api/v1/imported')).json().items;
    expect(list).toEqual([
      {
        name: 'imp',
        namespace: 'default',
        subject: 'CN=web',
        notAfter: '2027-01-01T00:00:00Z',
        isCA: false,
        hasKey: true,
      },
    ]);
    const d = (await app.inject('/api/v1/imported/default/imp')).json();
    expect(d.secret.certificates.chain[0].commonName).toBe('web.test.example');
    expect((await app.inject('/api/v1/imported/default/other')).statusCode).toBe(404);
    const exp = await app.inject({
      method: 'POST',
      url: '/api/v1/imported/default/imp/export',
      headers: H,
      payload: { format: 'fullchain.pem' },
    });
    expect(exp.statusCode).toBe(200);
    expect(exp.headers['content-disposition']).toBe(
      'attachment; filename="default_imp.fullchain.pem"',
    );
    expect(
      (await app.inject({ method: 'DELETE', url: '/api/v1/imported/default/imp', headers: H }))
        .statusCode,
    ).toBe(200);
    expect(f.getStored(SECRETS, 'default', 'imp')).toBeUndefined();
  });
});

describe('export (FR-EXP-1..5)', () => {
  function seed() {
    const f = new FakeKubeTransport();
    f.add(`${CM}/certificates`, certificate('web', 'default'));
    f.add(SECRETS, tlsSecret('web-tls', 'default'));
    f.add(`${CM}/clusterissuers`, issuer('corp', undefined, { ca: { secretName: 'corp-ca' } }));
    f.add(
      SECRETS,
      tlsSecret('corp-ca', 'cert-manager', {
        crt: fixture('test-root-ca.crt'),
        ca: fixture('test-root-ca.crt'),
      }),
    );
    return f;
  }

  it('exports certificates without confirmation and never caches', async () => {
    const { app } = await start(seed());
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/certificates/default/web/export',
      headers: H,
      payload: { format: 'tls.crt' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toContain('BEGIN CERTIFICATE');
    expect(res.body).not.toContain('PRIVATE KEY');
  });

  it('requires includeKey for the private key', async () => {
    const { app } = await start(seed());
    const no = await app.inject({
      method: 'POST',
      url: '/api/v1/certificates/default/web/export',
      headers: H,
      payload: { format: 'tls.key' },
    });
    expect(no.statusCode).toBe(400);
    const yes = await app.inject({
      method: 'POST',
      url: '/api/v1/certificates/default/web/export',
      headers: H,
      payload: { format: 'tls.key', includeKey: true },
    });
    expect(yes.statusCode).toBe(200);
    expect(yes.body).toContain('PRIVATE KEY');
    const zip = await app.inject({
      method: 'POST',
      url: '/api/v1/certificates/default/web/export',
      headers: H,
      payload: { format: 'zip', includeKey: true },
    });
    expect(zip.headers['content-type']).toBe('application/zip');
    expect(zip.headers['content-disposition']).toContain('default_web.zip');
  });

  it('requires the typed name for CA keys (FR-EXP-3)', async () => {
    const { app } = await start(seed());
    const url = '/api/v1/clusterissuers/corp/export';
    const no = await app.inject({
      method: 'POST',
      url,
      headers: H,
      payload: { format: 'tls.key', includeKey: true },
    });
    expect(no.statusCode).toBe(400);
    expect(no.json().message).toMatch(/CA key/);
    const yes = await app.inject({
      method: 'POST',
      url,
      headers: H,
      payload: { format: 'tls.key', includeKey: true, confirmName: 'corp' },
    });
    expect(yes.statusCode).toBe(200);
    expect(yes.headers['content-disposition']).toContain('cert-manager_corp.tls.key');
    const certOnly = await app.inject({
      method: 'POST',
      url,
      headers: H,
      payload: { format: 'ca.crt' },
    });
    expect(certOnly.statusCode).toBe(200);
  });

  it('refuses non-CA issuers', async () => {
    const f = seed();
    f.add(`${CM}/clusterissuers`, issuer('self', undefined, { selfSigned: {} }));
    const { app } = await start(f);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/clusterissuers/self/export',
      headers: H,
      payload: { format: 'ca.crt' },
    });
    expect(res.statusCode).toBe(400);
  });
});
