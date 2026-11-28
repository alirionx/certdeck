import { computed, ref, watch, type Ref } from 'vue';
import type { z } from 'zod';
import { getJson } from '../api/client.js';
import { useNamespacesStore } from '../stores/namespaces.js';
import { usePolling } from './polling.js';

export type StatusFilter = 'all' | 'Ready' | 'NotReady' | 'Unknown';

/**
 * Loads a list endpoint for the selected namespaces, polls it (FR-GEN-6) and offers the text
 * search and status filter of FR-GEN-1.
 */
export function useResourceList<T extends { ready?: string; name: string; namespace?: string }>(
  path: string,
  schema: z.ZodType<{ items: T[] }>,
  opts: { namespaced?: boolean } = {},
) {
  const namespaces = useNamespacesStore();
  const items = ref([]) as Ref<T[]>;
  const error = ref<unknown>(null);
  const loaded = ref(false);
  const search = ref('');
  const status = ref<StatusFilter>('all');

  async function load(): Promise<void> {
    try {
      const q = opts.namespaced === false ? '' : namespaces.query();
      items.value = (await getJson(`${path}${q}`, schema)).items;
      error.value = null;
    } catch (err) {
      error.value = err;
    } finally {
      loaded.value = true;
    }
  }

  const { loading, refresh } = usePolling(load);
  watch(
    () => namespaces.selected,
    () => void refresh(),
    { deep: true },
  );

  const filtered = computed(() =>
    status.value === 'all' ? items.value : items.value.filter((i) => i.ready === status.value),
  );

  return { items, filtered, error, loading, loaded, search, status, refresh };
}

export const STATUS_FILTERS: { title: string; value: StatusFilter }[] = [
  { title: 'All states', value: 'all' },
  { title: 'Ready', value: 'Ready' },
  { title: 'Not ready', value: 'NotReady' },
  { title: 'Unknown', value: 'Unknown' },
];

/** Case-insensitive search over all string values of a row, including nested arrays. */
export function rowFilter(_value: unknown, query: string, item?: { raw: unknown }): boolean {
  if (!item) return false;
  const q = query.trim().toLowerCase();
  const walk = (v: unknown): boolean => {
    if (typeof v === 'string') return v.toLowerCase().includes(q);
    if (Array.isArray(v)) return v.some(walk);
    if (v && typeof v === 'object') return Object.values(v).some(walk);
    return false;
  };
  return walk(item.raw);
}
