import { onBeforeUnmount, onMounted, ref } from 'vue';

/** Default list refresh interval (FR-GEN-6). */
export const DEFAULT_POLL_MS = 10_000;

/**
 * Runs `fn` now and then every `intervalMs`, paused while the browser tab is hidden (FR-GEN-6).
 * When the tab becomes visible again, it refreshes immediately. Overlapping runs are skipped.
 */
export function usePolling(fn: () => Promise<void>, intervalMs = DEFAULT_POLL_MS) {
  const loading = ref(false);
  let timer: ReturnType<typeof setInterval> | undefined;

  async function run(): Promise<void> {
    if (loading.value) return;
    loading.value = true;
    try {
      await fn();
    } finally {
      loading.value = false;
    }
  }

  function start(): void {
    stop();
    timer = setInterval(() => void run(), intervalMs);
  }
  function stop(): void {
    if (timer) clearInterval(timer);
    timer = undefined;
  }
  function onVisibility(): void {
    if (document.hidden) stop();
    else {
      void run();
      start();
    }
  }

  onMounted(() => {
    void run();
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
  });
  onBeforeUnmount(() => {
    stop();
    document.removeEventListener('visibilitychange', onVisibility);
  });

  return { loading, refresh: run };
}
