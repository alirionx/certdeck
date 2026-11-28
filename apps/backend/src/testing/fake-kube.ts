import { ApiException } from '@kubernetes/client-node';
import type { HttpMethod, KubeTransport, RestRequest } from '../k8s/rest.js';

interface StoredObject {
  apiVersion?: string;
  kind?: string;
  metadata: {
    name: string;
    namespace?: string;
    uid?: string;
    resourceVersion?: string;
    labels?: Record<string, string>;
    annotations?: Record<string, string>;
    [k: string]: unknown;
  };
  [k: string]: unknown;
}

export interface RecordedCall {
  method: HttpMethod;
  path: string;
  req: RestRequest;
}

const status = (code: number, reason: string, message: string) =>
  new ApiException(code, message, JSON.stringify({ kind: 'Status', code, reason, message }), {});

/**
 * In-memory Kubernetes API for route tests: stores objects by collection path (e.g.
 * `/apis/cert-manager.io/v1/certificates`), supports list, get, create, replace, merge patch,
 * delete, label selectors on lists, secrets metadata lists and served API groups.
 */
export class FakeKubeTransport implements KubeTransport {
  readonly calls: RecordedCall[] = [];
  /** `group/version` → served resource names (discovery). */
  served = new Map<string, string[]>([
    [
      'cert-manager.io/v1',
      ['certificates', 'certificaterequests', 'issuers', 'clusterissuers', 'certificates/status'],
    ],
    ['acme.cert-manager.io/v1', ['orders', 'challenges']],
  ]);
  /** Fails the next matching request (e.g. to simulate a webhook rejection). */
  failNext?: { method?: HttpMethod; pathIncludes?: string; error: Error };
  private objects = new Map<string, StoredObject>();
  private uid = 0;
  events: Record<string, unknown>[] = [];
  namespaces = ['cert-manager', 'default', 'team-a'];

  /** Adds an object; the collection is derived from apiVersion/kind. */
  add(collection: string, obj: StoredObject): this {
    const o = structuredClone(obj);
    o.metadata.uid ??= `uid-${++this.uid}`;
    o.metadata.resourceVersion ??= '1';
    this.objects.set(this.key(collection, o.metadata.namespace, o.metadata.name), o);
    return this;
  }

  getStored(collection: string, ns: string | undefined, name: string) {
    return this.objects.get(this.key(collection, ns, name));
  }

  private key(collection: string, ns: string | undefined, name: string) {
    return `${collection}|${ns ?? ''}|${name}`;
  }

  /** Splits a REST path into collection, namespace and name. */
  private parse(path: string) {
    const m =
      /^(\/apis?\/(?:[^/]+\/)?v1(?:alpha1|beta1)?)(?:\/namespaces\/([^/]+))?\/([^/]+)(?:\/([^/]+))?(?:\/(status))?$/.exec(
        path,
      );
    if (!m) return undefined;
    const [, base, ns, plural, name, sub] = m;
    return {
      collection: `${base}/${plural}`,
      ns: ns ? decodeURIComponent(ns) : undefined,
      name: name ? decodeURIComponent(name) : undefined,
      sub,
    };
  }

  private matchesSelector(o: StoredObject, selector?: string) {
    if (!selector) return true;
    return selector.split(',').every((term) => {
      const [k, v] = term.split('=');
      // `key` alone is an existence selector.
      return v === undefined
        ? o.metadata.labels?.[k!] !== undefined
        : o.metadata.labels?.[k!] === v;
    });
  }

  async request<T>(method: HttpMethod, path: string, req: RestRequest = {}): Promise<T> {
    this.calls.push({ method, path, req });
    const f = this.failNext;
    if (
      f &&
      (!f.method || f.method === method) &&
      (!f.pathIncludes || path.includes(f.pathIncludes))
    ) {
      this.failNext = undefined;
      throw f.error;
    }
    if (path === '/version') return { gitVersion: 'v1.35.0' } as T;
    const disc = /^\/apis\/([^/]+)\/([^/]+)$/.exec(path);
    if (disc && method === 'GET') {
      const served = this.served.get(`${disc[1]}/${disc[2]}`);
      if (!served)
        throw status(404, 'NotFound', 'the server could not find the requested resource');
      return { resources: served.map((name) => ({ name })) } as T;
    }
    if (path.startsWith('/apis/apps/v1/namespaces/cert-manager/deployments/cert-manager')) {
      return { metadata: { labels: { 'app.kubernetes.io/version': 'v1.21.3' } } } as T;
    }
    if (path === '/api/v1/namespaces' && method === 'GET') {
      return { items: this.namespaces.map((name) => ({ metadata: { name } })) } as T;
    }
    const p = this.parse(path);
    if (!p) throw status(404, 'NotFound', `no route for ${path}`);
    if (p.collection === '/api/v1/events') {
      const sel = req.query?.fieldSelector ?? '';
      const items = this.events.filter((e) => {
        const io = e.involvedObject as { kind: string; name: string; namespace?: string };
        return (
          sel.includes(`involvedObject.kind=${io.kind}`) &&
          sel.includes(`involvedObject.name=${io.name}`)
        );
      });
      return { items } as T;
    }

    if (method === 'GET' && !p.name) {
      let items = [...this.objects.entries()]
        .filter(
          ([k]) =>
            k.startsWith(`${p.collection}|${p.ns ?? ''}`) ||
            (!p.ns && k.startsWith(`${p.collection}|`)),
        )
        .map(([, o]) => o)
        .filter((o) => this.matchesSelector(o, req.query?.labelSelector));
      const typeSel = /type=(.+)/.exec(req.query?.fieldSelector ?? '')?.[1];
      if (typeSel) items = items.filter((o) => o.type === typeSel);
      if (req.accept?.includes('PartialObjectMetadataList')) {
        return { items: items.map((o) => ({ metadata: structuredClone(o.metadata) })) } as T;
      }
      return { items: structuredClone(items), metadata: {} } as T;
    }

    const k = this.key(p.collection, p.ns, p.name ?? '');
    const existing = this.objects.get(k);
    const dryRun = req.query?.dryRun === 'All';
    switch (method) {
      case 'GET':
        if (!existing) throw status(404, 'NotFound', `${p.name} not found`);
        return structuredClone(existing) as T;
      case 'POST': {
        const body = structuredClone(req.body) as StoredObject;
        const key = this.key(p.collection, p.ns ?? body.metadata.namespace, body.metadata.name);
        if (this.objects.has(key))
          throw status(409, 'AlreadyExists', `${body.metadata.name} already exists`);
        body.metadata.uid = `uid-${++this.uid}`;
        body.metadata.resourceVersion = '1';
        body.metadata.creationTimestamp ??= new Date().toISOString();
        if (!dryRun) this.objects.set(key, body);
        return structuredClone(body) as T;
      }
      case 'PUT': {
        if (!existing) throw status(404, 'NotFound', `${p.name} not found`);
        const body = structuredClone(req.body) as StoredObject;
        const rv = body.metadata.resourceVersion;
        if (rv && rv !== existing.metadata.resourceVersion) {
          throw status(409, 'Conflict', 'the object has been modified');
        }
        body.metadata.uid = existing.metadata.uid;
        body.metadata.resourceVersion = String(Number(existing.metadata.resourceVersion ?? 1) + 1);
        if (!dryRun) this.objects.set(k, body);
        return structuredClone(body) as T;
      }
      case 'PATCH': {
        if (req.contentType === 'application/apply-patch+yaml') {
          const body = structuredClone(req.body) as StoredObject;
          const merged = existing
            ? { ...existing, ...body, metadata: { ...existing.metadata, ...body.metadata } }
            : body;
          merged.metadata.uid ??= `uid-${++this.uid}`;
          if (!dryRun) this.objects.set(k, merged);
          return structuredClone(merged) as T;
        }
        if (!existing) throw status(404, 'NotFound', `${p.name} not found`);
        const merged = mergePatch(structuredClone(existing), req.body) as StoredObject;
        if (!dryRun) this.objects.set(k, merged);
        return structuredClone(merged) as T;
      }
      case 'DELETE':
        if (!existing) throw status(404, 'NotFound', `${p.name} not found`);
        this.objects.delete(k);
        return { kind: 'Status', status: 'Success' } as T;
    }
  }
}

/** RFC 7386 JSON merge patch. */
export function mergePatch(target: unknown, patch: unknown): unknown {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch;
  const out: Record<string, unknown> =
    target && typeof target === 'object' && !Array.isArray(target)
      ? { ...(target as Record<string, unknown>) }
      : {};
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (v === null) delete out[k];
    else out[k] = mergePatch(out[k], v);
  }
  return out;
}

export const CM = '/apis/cert-manager.io/v1';
export const ACME = '/apis/acme.cert-manager.io/v1';
export const SECRETS = '/api/v1/secrets';
