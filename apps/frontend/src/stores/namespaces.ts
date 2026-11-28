import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
import { NamespaceListSchema } from '@certdeck/shared';
import { getJson } from '../api/client.js';

const STORAGE_KEY = 'certdeck-namespaces';

function stored(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Namespace context of the app bar (FR-UI-1) and the namespace filter of all lists (FR-GEN-1):
 * multi-select, empty = "All namespaces". The selection is a per-browser convenience.
 */
export const useNamespacesStore = defineStore('namespaces', () => {
  const available = ref<string[]>([]);
  const selected = ref<string[]>(stored());
  const error = ref<unknown>(null);

  watch(selected, (v) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
    } catch {
      // Storage unavailable: the selection lasts for this page only.
    }
  });

  async function load(): Promise<void> {
    try {
      available.value = (await getJson('namespaces', NamespaceListSchema)).namespaces;
      // Drop namespaces that no longer exist.
      selected.value = selected.value.filter((n) => available.value.includes(n));
      error.value = null;
    } catch (err) {
      error.value = err;
    }
  }

  /** Query string for list endpoints. */
  function query(): string {
    return selected.value.length
      ? `?namespace=${encodeURIComponent(selected.value.join(','))}`
      : '';
  }

  return { available, selected, error, load, query };
});
