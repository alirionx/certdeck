import { ApiErrorBodySchema, CSRF_HEADER, CSRF_HEADER_VALUE, ErrorCode } from '@certdeck/shared';
import type { z } from 'zod';

/** A failed API call with the backend's error shape (FR-API-2). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface Handlers {
  /** 401 on a non-auth endpoint: the session expired. */
  unauthorized?: () => void;
  /** 503 CERT_MANAGER_NOT_INSTALLED: switch to disabled mode (FR-CM-2). */
  certManagerMissing?: () => void;
}
const handlers: Handlers = {};

export function onUnauthorized(fn: () => void): void {
  handlers.unauthorized = fn;
}
export function onCertManagerMissing(fn: () => void): void {
  handlers.certManagerMissing = fn;
}

export const API = '/api/v1';

async function toApiError(res: Response): Promise<ApiError> {
  const text = await res.text().catch(() => '');
  try {
    const body = ApiErrorBodySchema.parse(JSON.parse(text));
    return new ApiError(res.status, body.code, body.message, body.details);
  } catch {
    return new ApiError(res.status, 'HTTP_ERROR', `${res.status} ${res.statusText}`.trim(), text);
  }
}

/** The single fetch wrapper of the SPA (CLAUDE.md conventions). */
export async function request(
  method: Method,
  path: string,
  body?: unknown,
  init: { signal?: AbortSignal } = {},
): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  // FR-AUTH-33: the backend rejects mutating requests without this header.
  if (method !== 'GET') headers[CSRF_HEADER] = CSRF_HEADER_VALUE;
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  const url = path.startsWith('/') ? path : `${API}/${path}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: init.signal,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'The backend is not reachable', String(err));
  }
  if (res.ok) return res;
  const error = await toApiError(res);
  if (res.status === 401 && !url.startsWith(`${API}/auth/`)) handlers.unauthorized?.();
  if (res.status === 503 && error.code === ErrorCode.CertManagerNotInstalled) {
    handlers.certManagerMissing?.();
  }
  throw error;
}

/** JSON request validated with the shared Zod schema. */
export async function api<T extends z.ZodType>(
  method: Method,
  path: string,
  schema: T,
  body?: unknown,
): Promise<z.output<T>> {
  const res = await request(method, path, body);
  return schema.parse(await res.json());
}

export const getJson = <T extends z.ZodType>(path: string, schema: T) => api('GET', path, schema);

/** Request without a (relevant) response body. */
export async function apiVoid(method: Method, path: string, body?: unknown): Promise<void> {
  await request(method, path, body);
}

/** POST that answers with a file; the browser saves it under the Content-Disposition name. */
export async function apiDownload(path: string, body: unknown, fallbackName: string) {
  const res = await request('POST', path, body);
  const name =
    /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}
