import {
  RESOURCES,
  type KubeEvent,
  type KubeObject,
  type ResourceDef,
  type ResourceType,
} from '@certdeck/shared';
import { isNotFound } from './errors.js';
import type { KubeTransport } from './rest.js';

/** A Secret as the backend handles it internally; `data` never leaves the backend (FR-API-1). */
export interface SecretObject {
  apiVersion?: string;
  kind?: string;
  metadata: KubeObject['metadata'];
  type?: string;
  data?: Record<string, string>;
}

/** Secret metadata as list and picker endpoints may expose it. */
export interface SecretMeta {
  name: string;
  namespace: string;
  type?: string;
  labels: Record<string, string>;
  annotations: Record<string, string>;
  creationTimestamp?: string;
}

export interface WriteOptions {
  dryRun?: boolean;
}

interface List<T> {
  items: T[];
  metadata?: { continue?: string };
}

const FIELD_MANAGER = 'certdeck';

function basePath(def: ResourceDef): string {
  return def.group ? `/apis/${def.group}/${def.version}` : `/api/${def.version}`;
}

/** REST path of a resource type, optionally for one namespace and one object. */
export function resourcePath(def: ResourceDef, namespace?: string, name?: string): string {
  const ns = def.namespaced && namespace ? `/namespaces/${encodeURIComponent(namespace)}` : '';
  const n = name ? `/${encodeURIComponent(name)}` : '';
  return `${basePath(def)}${ns}/${def.plural}${n}`;
}

const dry = (o?: WriteOptions) => (o?.dryRun ? { dryRun: 'All' } : {});

/**
 * Typed helpers for everything the app reads and writes in Kubernetes. Route handlers only use this
 * wrapper, never the transport (CLAUDE.md). Namespace scoping (FR-RBAC-1): an empty `allowed`
 * list means all namespaces; otherwise list calls go to each allowed namespace.
 */
export class Kube {
  constructor(
    private readonly t: KubeTransport,
    readonly allowedNamespaces: string[] = [],
  ) {}

  /** Namespaces a list should cover: the requested ones within the allowed ones; [] = all. */
  scope(requested?: string[]): string[] {
    const req = (requested ?? []).filter(Boolean);
    if (!this.allowedNamespaces.length) return req;
    if (!req.length) return this.allowedNamespaces;
    return req.filter((n) => this.allowedNamespaces.includes(n));
  }

  isNamespaceAllowed(ns: string): boolean {
    return !this.allowedNamespaces.length || this.allowedNamespaces.includes(ns);
  }

  private async listAll<T>(path: string, query: Record<string, string | undefined> = {}) {
    const items: T[] = [];
    let cont: string | undefined;
    do {
      const page = await this.t.request<List<T>>('GET', path, {
        query: { ...query, limit: '500', continue: cont },
      });
      items.push(...(page.items ?? []));
      cont = page.metadata?.continue || undefined;
    } while (cont);
    return items;
  }

  /** Lists objects of a type across the scoped namespaces with one call per namespace (NFR-PERF-1). */
  async list(
    type: ResourceType,
    namespaces?: string[],
    labelSelector?: string,
  ): Promise<KubeObject[]> {
    const def = RESOURCES[type];
    const query = { labelSelector };
    const fill = (o: KubeObject): KubeObject => ({
      ...o,
      apiVersion: `${def.group}/${def.version}`,
      kind: def.kind,
    });
    if (!def.namespaced)
      return (await this.listAll<KubeObject>(resourcePath(def), query)).map(fill);
    const scoped = this.scope(namespaces);
    if (!scoped.length) {
      return (await this.listAll<KubeObject>(resourcePath(def), query)).map(fill);
    }
    const lists = await Promise.all(
      scoped.map((ns) =>
        this.listAll<KubeObject>(resourcePath(def, ns), query).catch((err: unknown) => {
          // A namespace from WATCH_NAMESPACES that does not exist is not an error.
          if (isNotFound(err)) return [];
          throw err;
        }),
      ),
    );
    return lists.flat().map(fill);
  }

  /** Lists one namespace without WATCH_NAMESPACES scoping (the app's own CRDs in the release namespace). */
  async listIn(type: ResourceType, namespace: string): Promise<KubeObject[]> {
    const def = RESOURCES[type];
    return (await this.listAll<KubeObject>(resourcePath(def, namespace))).map((o) => ({
      ...o,
      apiVersion: `${def.group}/${def.version}`,
      kind: def.kind,
    }));
  }

  get(type: ResourceType, namespace: string | undefined, name: string): Promise<KubeObject> {
    return this.t.request<KubeObject>('GET', resourcePath(RESOURCES[type], namespace, name));
  }

  async getOptional(type: ResourceType, namespace: string | undefined, name: string) {
    try {
      return await this.get(type, namespace, name);
    } catch (err) {
      if (isNotFound(err)) return undefined;
      throw err;
    }
  }

  create(type: ResourceType, obj: KubeObject, o?: WriteOptions): Promise<KubeObject> {
    const def = RESOURCES[type];
    return this.t.request('POST', resourcePath(def, obj.metadata.namespace), {
      body: obj,
      query: { ...dry(o), fieldManager: FIELD_MANAGER },
    });
  }

  replace(type: ResourceType, obj: KubeObject, o?: WriteOptions): Promise<KubeObject> {
    const def = RESOURCES[type];
    return this.t.request('PUT', resourcePath(def, obj.metadata.namespace, obj.metadata.name), {
      body: obj,
      query: { ...dry(o), fieldManager: FIELD_MANAGER },
    });
  }

  /** Server-side apply (create or update) for "Create from YAML" (FR-GEN-4). */
  apply(type: ResourceType, obj: KubeObject, o?: WriteOptions): Promise<KubeObject> {
    const def = RESOURCES[type];
    return this.t.request('PATCH', resourcePath(def, obj.metadata.namespace, obj.metadata.name), {
      body: obj,
      contentType: 'application/apply-patch+yaml',
      query: { ...dry(o), fieldManager: FIELD_MANAGER, force: 'true' },
    });
  }

  async delete(type: ResourceType, namespace: string | undefined, name: string): Promise<void> {
    await this.t.request('DELETE', resourcePath(RESOURCES[type], namespace, name), {
      body: { kind: 'DeleteOptions', apiVersion: 'v1', propagationPolicy: 'Background' },
    });
  }

  /** JSON merge patch of an object (spec/metadata). */
  patch(
    type: ResourceType,
    namespace: string | undefined,
    name: string,
    patch: unknown,
  ): Promise<KubeObject> {
    return this.t.request('PATCH', resourcePath(RESOURCES[type], namespace, name), {
      body: patch,
      contentType: 'application/merge-patch+json',
      query: { fieldManager: FIELD_MANAGER },
    });
  }

  /** JSON merge patch of the status subresource (renew, approve/deny; FR-CERT-5, FR-CR-3). */
  patchStatus(
    type: ResourceType,
    namespace: string | undefined,
    name: string,
    patch: unknown,
  ): Promise<KubeObject> {
    return this.t.request('PATCH', `${resourcePath(RESOURCES[type], namespace, name)}/status`, {
      body: patch,
      contentType: 'application/merge-patch+json',
      query: { fieldManager: FIELD_MANAGER },
    });
  }

  // --- core resources ----------------------------------------------------------------------

  /** Reads a Secret including its data; for backend-internal use only (FR-API-1). */
  async getSecret(namespace: string, name: string): Promise<SecretObject | undefined> {
    try {
      return await this.t.request<SecretObject>(
        'GET',
        `/api/v1/namespaces/${encodeURIComponent(namespace)}/secrets/${encodeURIComponent(name)}`,
      );
    } catch (err) {
      if (isNotFound(err)) return undefined;
      throw err;
    }
  }

  createSecret(secret: SecretObject, o?: WriteOptions): Promise<SecretObject> {
    return this.t.request(
      'POST',
      `/api/v1/namespaces/${encodeURIComponent(secret.metadata.namespace ?? '')}/secrets`,
      { body: { apiVersion: 'v1', kind: 'Secret', ...secret }, query: { ...dry(o) } },
    );
  }

  replaceSecret(secret: SecretObject, o?: WriteOptions): Promise<SecretObject> {
    const ns = encodeURIComponent(secret.metadata.namespace ?? '');
    return this.t.request(
      'PUT',
      `/api/v1/namespaces/${ns}/secrets/${encodeURIComponent(secret.metadata.name)}`,
      { body: { apiVersion: 'v1', kind: 'Secret', ...secret }, query: { ...dry(o) } },
    );
  }

  async deleteSecret(namespace: string, name: string): Promise<void> {
    await this.t.request(
      'DELETE',
      `/api/v1/namespaces/${encodeURIComponent(namespace)}/secrets/${encodeURIComponent(name)}`,
    );
  }

  /**
   * Lists Secrets as metadata only. The API server is asked for PartialObjectMetadata, so secret
   * data is never even transferred (FR-API-1); `type` filters with a field selector.
   */
  async listSecretMeta(
    namespaces: string[] | undefined,
    opts: { labelSelector?: string; type?: string } = {},
  ): Promise<SecretMeta[]> {
    const query = {
      labelSelector: opts.labelSelector,
      fieldSelector: opts.type ? `type=${opts.type}` : undefined,
    };
    const get = async (path: string) => {
      const res = await this.t.request<List<{ metadata: KubeObject['metadata'] }>>('GET', path, {
        query,
        accept: 'application/json;as=PartialObjectMetadataList;g=meta.k8s.io;v=v1',
      });
      return res.items ?? [];
    };
    const scoped = this.scope(namespaces);
    const items = scoped.length
      ? (
          await Promise.all(
            scoped.map((ns) =>
              get(`/api/v1/namespaces/${encodeURIComponent(ns)}/secrets`).catch((e: unknown) => {
                if (isNotFound(e)) return [];
                throw e;
              }),
            ),
          )
        ).flat()
      : await get('/api/v1/secrets');
    return items.map((s) => ({
      name: s.metadata.name,
      namespace: s.metadata.namespace ?? '',
      ...(opts.type ? { type: opts.type } : {}),
      labels: s.metadata.labels ?? {},
      annotations: s.metadata.annotations ?? {},
      ...(s.metadata.creationTimestamp ? { creationTimestamp: s.metadata.creationTimestamp } : {}),
    }));
  }

  async listNamespaces(): Promise<string[]> {
    if (this.allowedNamespaces.length) return [...this.allowedNamespaces].sort();
    const res = await this.t.request<List<{ metadata: { name: string } }>>(
      'GET',
      '/api/v1/namespaces',
    );
    return res.items.map((n) => n.metadata.name).sort();
  }

  /** Events of one object (FR-GEN-2), newest first. */
  async listEvents(
    kind: string,
    namespace: string | undefined,
    name: string,
  ): Promise<KubeEvent[]> {
    const fieldSelector = `involvedObject.kind=${kind},involvedObject.name=${name}`;
    // Events of cluster-scoped objects (ClusterIssuer) land in the default namespace.
    const path = `/api/v1/namespaces/${encodeURIComponent(namespace || 'default')}/events`;
    const res = await this.t.request<
      List<{
        type?: string;
        reason?: string;
        message?: string;
        count?: number;
        firstTimestamp?: string;
        lastTimestamp?: string;
        eventTime?: string;
        source?: { component?: string };
        reportingComponent?: string;
        metadata: { creationTimestamp?: string };
      }>
    >('GET', path, { query: { fieldSelector } });
    return res.items
      .map((e) => {
        const last = e.lastTimestamp ?? e.eventTime ?? e.metadata.creationTimestamp;
        const source = e.source?.component || e.reportingComponent;
        return {
          type: e.type ?? 'Normal',
          reason: e.reason ?? '',
          message: e.message ?? '',
          count: e.count ?? 1,
          ...(e.firstTimestamp ? { firstTimestamp: e.firstTimestamp } : {}),
          ...(last ? { lastTimestamp: last } : {}),
          ...(source ? { source } : {}),
        };
      })
      .sort((a, b) => (b.lastTimestamp ?? '').localeCompare(a.lastTimestamp ?? ''));
  }

  // --- discovery and health -----------------------------------------------------------------

  /** Resource names served for a group/version, or undefined if the group is not served. */
  async apiResources(group: string, version: string): Promise<string[] | undefined> {
    try {
      const res = await this.t.request<{ resources: { name: string }[] }>(
        'GET',
        `/apis/${group}/${version}`,
      );
      return res.resources.map((r) => r.name);
    } catch (err) {
      if (isNotFound(err)) return undefined;
      throw err;
    }
  }

  /** Value of a label of a Deployment, best effort (cert-manager version, FR-CM-1). */
  async deploymentLabel(namespace: string, name: string, label: string) {
    const d = await this.t.request<{ metadata: { labels?: Record<string, string> } }>(
      'GET',
      `/apis/apps/v1/namespaces/${encodeURIComponent(namespace)}/deployments/${encodeURIComponent(name)}`,
    );
    return d.metadata.labels?.[label];
  }

  async ping(): Promise<boolean> {
    await this.t.request('GET', '/version');
    return true;
  }
}
