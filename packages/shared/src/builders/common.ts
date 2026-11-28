import { z } from 'zod';

/** Drops undefined values, empty strings, empty arrays and empty objects (recursively). */
export function prune<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(prune).filter((v) => !isEmpty(v)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const p = prune(v);
      if (!isEmpty(p)) out[k] = p;
    }
    return out as T;
  }
  return value;
}

function isEmpty(v: unknown): boolean {
  if (v === undefined || v === null || v === '') return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'object') return Object.keys(v as object).length === 0;
  return false;
}

/** Go duration as cert-manager accepts it (e.g. 2160h, 90m, 1h30m). */
export const GoDurationSchema = z
  .string()
  .regex(/^(\d+(\.\d+)?(ns|us|µs|ms|s|m|h))+$/, 'Use a duration like 2160h, 720h or 1h30m');

export const SecretKeyRefSchema = z.object({
  name: z.string().min(1, 'Secret name is required'),
  key: z.string().min(1, 'Key is required'),
});
export type SecretKeyRef = z.infer<typeof SecretKeyRefSchema>;

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
export const asObject = obj;
export const asString = (v: unknown): string => (typeof v === 'string' ? v : '');
export const asStrings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
export const asRecord = (v: unknown): Record<string, string> =>
  Object.fromEntries(Object.entries(obj(v)).filter(([, x]) => typeof x === 'string')) as Record<
    string,
    string
  >;

/**
 * Applies form-managed spec fields onto an existing spec: managed keys are replaced (or removed
 * when the form leaves them empty), unknown keys survive an edit (FR-CERT-4).
 */
export function mergeSpec(
  existing: Record<string, unknown> | undefined,
  built: Record<string, unknown>,
  managedKeys: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(existing ?? {}) };
  for (const k of managedKeys) delete out[k];
  return { ...out, ...built };
}
