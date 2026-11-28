import { ref, type Ref } from 'vue';
import type { z } from 'zod';
import { getJson } from '../api/client.js';
import { usePolling } from './polling.js';

/** Loads and polls one detail endpoint (FR-GEN-6). */
export function useResourceDetail<T>(path: () => string, schema: z.ZodType<T>) {
  const data = ref(null) as Ref<T | null>;
  const error = ref<unknown>(null);
  async function load(): Promise<void> {
    try {
      data.value = await getJson(path(), schema);
      error.value = null;
    } catch (err) {
      error.value = err;
    }
  }
  const { loading, refresh } = usePolling(load);
  return { data, error, loading, refresh };
}
