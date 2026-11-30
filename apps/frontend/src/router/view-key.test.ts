import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { createMemoryHistory, createRouter, RouterView, useRoute } from 'vue-router';
import { createVuetify } from 'vuetify';
import * as components from 'vuetify/components';
import * as directives from 'vuetify/directives';
import { routes, viewKey } from './index.js';

// jsdom lacks these browser APIs Vuetify uses.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

afterEach(() => vi.unstubAllGlobals());

const clusterIssuer = {
  name: 'homelab-ca',
  kind: 'ClusterIssuer',
  type: 'CA',
  ready: 'Ready',
  readyMessage: 'Signing CA verified',
};

// The same router-view setup as App.vue.
const Host = defineComponent(() => {
  const route = useRoute();
  return () => h(RouterView, { key: viewKey(route) });
});

/** Regression: switching from Cluster Issuers to Issuers showed the cluster issuers (FR-ISS-1). */
describe('top-level router-view', () => {
  it('does not reuse the Issuers view between /clusterissuers and /issuers', async () => {
    const fetch = vi.fn(async (url: string) => {
      const items = url.includes('/clusterissuers') ? [clusterIssuer] : [];
      return new Response(JSON.stringify({ items, namespaces: [] }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetch);
    const router = createRouter({ history: createMemoryHistory(), routes });
    await router.push('/clusterissuers');
    const w = mount(Host, {
      attachTo: document.body,
      global: { plugins: [createPinia(), router, createVuetify({ components, directives })] },
    });
    await flushPromises();
    expect(w.text()).toContain('homelab-ca');

    await router.push('/issuers');
    await flushPromises();
    expect(w.text()).toContain('Issuers');
    expect(w.text()).not.toContain('homelab-ca');
    expect(w.text()).toContain('No issuers found');
    expect(fetch.mock.calls.some(([url]) => /\/api\/v1\/issuers/.test(url))).toBe(true);
    w.unmount();
  });
});
