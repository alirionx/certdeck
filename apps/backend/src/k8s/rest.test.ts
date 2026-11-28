import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ApiException, KubeConfig } from '@kubernetes/client-node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isConflict, isNotFound } from './errors.js';
import { KubeRestClient } from './rest.js';

let server: Server;
let client: KubeRestClient;
const seen: { method?: string; url?: string; type?: string; auth?: string; body: string }[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push({
        method: req.method,
        url: req.url,
        type: req.headers['content-type'],
        auth: req.headers.authorization,
        body,
      });
      if (req.url?.startsWith('/missing')) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ kind: 'Status', reason: 'NotFound', message: 'gone' }));
      } else if (req.url?.startsWith('/conflict')) {
        res.writeHead(409);
        res.end('{"reason":"AlreadyExists"}');
      } else if (req.url?.startsWith('/empty')) {
        res.writeHead(200);
        res.end();
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, url: req.url }));
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const kc = new KubeConfig();
  kc.loadFromOptions({
    clusters: [
      {
        name: 'c',
        server: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        skipTLSVerify: true,
      },
    ],
    users: [{ name: 'u', token: 'test-token' }],
    contexts: [{ name: 'x', cluster: 'c', user: 'u' }],
    currentContext: 'x',
  });
  client = new KubeRestClient(kc, 2000);
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe('KubeRestClient', () => {
  it('sends auth, query and JSON bodies with the given content type', async () => {
    const res = await client.request<{ ok: boolean; url: string }>('PATCH', '/apis/x', {
      query: { dryRun: 'All', skip: undefined },
      body: { a: 1 },
      contentType: 'application/merge-patch+json',
    });
    expect(res.ok).toBe(true);
    const last = seen.at(-1)!;
    expect(last).toMatchObject({
      method: 'PATCH',
      url: '/apis/x?dryRun=All',
      type: 'application/merge-patch+json',
      auth: 'Bearer test-token',
      body: '{"a":1}',
    });
  });

  it('turns HTTP errors into ApiException with the status body', async () => {
    const err = await client.request('GET', '/missing').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiException);
    expect(isNotFound(err)).toBe(true);
    expect(isConflict(await client.request('POST', '/conflict').catch((e: unknown) => e))).toBe(
      true,
    );
  });

  it('handles empty bodies', async () => {
    expect(await client.request('DELETE', '/empty')).toBeUndefined();
  });

  it('reports network errors with their code', async () => {
    const kc = new KubeConfig();
    kc.loadFromOptions({
      clusters: [{ name: 'c', server: 'http://127.0.0.1:1', skipTLSVerify: true }],
      users: [{ name: 'u' }],
      contexts: [{ name: 'x', cluster: 'c', user: 'u' }],
      currentContext: 'x',
    });
    const err = (await new KubeRestClient(kc).request('GET', '/').catch((e: unknown) => e)) as {
      code?: string;
    };
    expect(err.code).toBe('ECONNREFUSED');
  });
});
