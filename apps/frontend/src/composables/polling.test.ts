import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { usePolling } from './polling.js';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

function host(fn: () => Promise<void>) {
  let api!: ReturnType<typeof usePolling>;
  const w = mount(
    defineComponent(() => {
      api = usePolling(fn, 1000);
      return () => h('div');
    }),
  );
  return { w, api: () => api };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('usePolling (FR-GEN-6)', () => {
  it('runs a refresh requested during a run once more afterwards', async () => {
    // Regression: a namespace change during a running poll was dropped, so the list kept
    // showing the previous selection until the next tick.
    const gates = [deferred(), deferred()];
    let calls = 0;
    const fn = vi.fn(() => gates[calls++]!.promise);
    const { w, api } = host(fn);
    expect(fn).toHaveBeenCalledTimes(1);

    let refreshed = false;
    void api()
      .refresh()
      .then(() => (refreshed = true));
    gates[0]!.resolve();
    await flushPromises();
    expect(fn).toHaveBeenCalledTimes(2);
    expect(refreshed).toBe(false);

    gates[1]!.resolve();
    await flushPromises();
    expect(refreshed).toBe(true);
    expect(api().loading.value).toBe(false);
    w.unmount();
  });

  it('skips timer ticks while a run is in flight', async () => {
    const gate = deferred();
    const fn = vi.fn(() => gate.promise);
    const { w } = host(fn);
    vi.advanceTimersByTime(3000);
    expect(fn).toHaveBeenCalledTimes(1);
    gate.resolve();
    await flushPromises();
    expect(fn).toHaveBeenCalledTimes(1);
    w.unmount();
  });

  it('polls on the interval and stops when unmounted', async () => {
    const fn = vi.fn(async () => undefined);
    const { w } = host(fn);
    await flushPromises();
    vi.advanceTimersByTime(1000);
    await flushPromises();
    expect(fn).toHaveBeenCalledTimes(2);
    w.unmount();
    vi.advanceTimersByTime(5000);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
