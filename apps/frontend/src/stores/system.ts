import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { SystemStatusSchema, type SystemStatus } from '@certdeck/shared';
import { api, getJson } from '../api/client.js';

/** System status (FR-CM-3): mode, auth and cert-manager state drive banners and navigation. */
export const useSystemStore = defineStore('system', () => {
  const status = ref<SystemStatus | null>(null);
  const error = ref<unknown>(null);
  const rechecking = ref(false);

  const certManagerInstalled = computed(() => status.value?.certManager.installed ?? true);

  async function load(): Promise<void> {
    try {
      status.value = await getJson('system/status', SystemStatusSchema);
      error.value = null;
    } catch (err) {
      error.value = err;
    }
  }

  async function recheck(): Promise<void> {
    rechecking.value = true;
    try {
      status.value = await api('POST', 'system/recheck', SystemStatusSchema);
    } finally {
      rechecking.value = false;
    }
  }

  return { status, error, rechecking, certManagerInstalled, load, recheck };
});
