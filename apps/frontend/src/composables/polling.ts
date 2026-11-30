import { onBeforeUnmount, onMounted, ref } from 'vue';

/** Default list refresh interval (FR-GEN-6). */
export const DEFAULT_POLL_MS = 10_000;

/**
 * Runs `fn` now and then every `intervalMs`, paused while the browser tab is hidden (FR-GEN-6).
 * When the tab becomes visible again, it refreshes immediately. Runs never overlap: a timer tick
 * during a run is skipped, but an explicit `refresh()` during a run queues one more run, because
 * the running one may use stale inputs (e.g. the namespace selection before a change, or the list
 * before a create). `refresh()` resolves once the data is current.
 */
export function usePolling(fn: () => Promise<void>, intervalMs = DEFAULT_POLL_MS) {
  const loading = ref(false);
  let timer: ReturnType<typeof setInterval> | undefined;
  let running: Promise<void> | undefined;
  let again = false;
  let unmounted = false;

  async function loop(): Promise<void> {
    loading.value = true;
    try {
      do {
        again = false;
        await fn();
      } while (again && !unmounted);
    } finally {
      loading.value = false;
      running = undefined;
    }
  }

  function run(): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    return (running = loop());
  }
  function tick(): void {
    if (!running) void run();
  }

  function start(): void {
    stop();
    timer = setInterval(tick, intervalMs);
  }
  function stop(): void {
    if (timer) clearInterval(timer);
    timer = undefined;
  }
  function onVisibility(): void {
    if (document.hidden) stop();
    else {
      tick();
      start();
    }
  }

  onMounted(() => {
    void run();
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
  });
  onBeforeUnmount(() => {
    unmounted = true;
    stop();
    document.removeEventListener('visibilitychange', onVisibility);
  });

  return { loading, refresh: run };
}
