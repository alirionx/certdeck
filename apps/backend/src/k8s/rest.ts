import http from 'node:http';
import https from 'node:https';
import { ApiException, KubeConfig } from '@kubernetes/client-node';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RestRequest {
  query?: Record<string, string | undefined>;
  body?: unknown;
  /** Defaults to application/json; patches pass their patch type. */
  contentType?: string;
  accept?: string;
}

/** Minimal REST transport; the {@link Kube} wrapper is built on top of it and mocked in tests. */
export interface KubeTransport {
  request<T>(method: HttpMethod, path: string, req?: RestRequest): Promise<T>;
}

const MAX_RESPONSE_BYTES = 64 * 1024 * 1024;

/**
 * Thin JSON client for the Kubernetes API using the app's own identity (FR-MODE-2). Credentials
 * (client certs, tokens, exec plugins, token file rotation) come from `KubeConfig` on every call.
 * We use our own transport instead of the generated clients because cert-manager resources are
 * CRDs and we need dry-run, status subresources and patch content types everywhere.
 */
export class KubeRestClient implements KubeTransport {
  private readonly server: URL;

  constructor(
    private readonly kc: KubeConfig,
    private readonly timeoutMs = 15_000,
  ) {
    const cluster = kc.getCurrentCluster();
    if (!cluster) throw new Error('No current cluster in the Kubernetes configuration');
    this.server = new URL(cluster.server);
  }

  /** Loads the in-cluster service account or the current kubeconfig context (§3.1). */
  static fromEnvironment(inCluster: boolean): KubeRestClient {
    const kc = new KubeConfig();
    if (inCluster) kc.loadFromCluster();
    else kc.loadFromDefault();
    return new KubeRestClient(kc);
  }

  get serverUrl(): string {
    return this.server.origin;
  }

  async request<T>(method: HttpMethod, path: string, req: RestRequest = {}): Promise<T> {
    const url = new URL(this.server.pathname.replace(/\/$/, '') + path, this.server);
    for (const [k, v] of Object.entries(req.query ?? {})) {
      if (v !== undefined) url.searchParams.set(k, v);
    }
    const opts: https.RequestOptions = {};
    await this.kc.applyToHTTPSOptions(opts);
    const payload = req.body === undefined ? undefined : JSON.stringify(req.body);
    const headers: Record<string, string> = {
      ...(opts.headers as Record<string, string> | undefined),
      Accept: req.accept ?? 'application/json',
      ...(payload !== undefined
        ? {
            'Content-Type': req.contentType ?? 'application/json',
            'Content-Length': String(Buffer.byteLength(payload)),
          }
        : {}),
    };
    const lib = url.protocol === 'http:' ? http : https;

    return new Promise<T>((resolve, reject) => {
      const r = lib.request(url, { ...opts, method, headers, timeout: this.timeoutMs }, (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > MAX_RESPONSE_BYTES) {
            r.destroy(new Error('Kubernetes API response too large'));
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          const status = res.statusCode ?? 0;
          if (status >= 400) {
            reject(
              new ApiException(
                status,
                `HTTP ${status} ${method} ${path}`,
                text,
                res.headers as Record<string, string>,
              ),
            );
            return;
          }
          try {
            resolve((text ? JSON.parse(text) : undefined) as T);
          } catch (err) {
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        });
        res.on('error', reject);
      });
      r.on('timeout', () =>
        r.destroy(Object.assign(new Error('Kubernetes API timeout'), { code: 'ETIMEDOUT' })),
      );
      r.on('error', reject);
      if (payload !== undefined) r.write(payload);
      r.end();
    });
  }
}
