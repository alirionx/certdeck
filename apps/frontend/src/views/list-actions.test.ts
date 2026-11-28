import { mount, flushPromises } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import { createVuetify } from 'vuetify';
import * as components from 'vuetify/components';
import * as directives from 'vuetify/directives';
import CertificateRequestsView from './CertificateRequestsView.vue';
import CertificatesView from './CertificatesView.vue';
import IssuersView from './IssuersView.vue';

// jsdom lacks these browser APIs Vuetify uses.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

afterEach(() => vi.unstubAllGlobals());

async function render(component: object, props: Record<string, unknown> = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ items: [], namespaces: [] }), { status: 200 })),
  );
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['certificate-new', 'issuer-new', 'clusterissuer-new', 'certificate'].map((name) => ({
      path: `/${name}`,
      name,
      component: { template: '<div />' },
    })),
  });
  const w = mount(component, {
    props,
    attachTo: document.body,
    global: { plugins: [createPinia(), router, createVuetify({ components, directives })] },
  });
  await flushPromises();
  return w;
}

/** Regression: the create actions of the list pages were once silently missing (FR-GEN-4). */
describe('list page actions', () => {
  it('certificates offer "New certificate" and "From YAML"', async () => {
    const w = await render(CertificatesView);
    expect(w.find('[data-testid="new-certificate"]').exists()).toBe(true);
    expect(w.text()).toContain('From YAML');
    w.unmount();
  });

  it('issuers and cluster issuers offer their create buttons', async () => {
    const issuers = await render(IssuersView);
    expect(issuers.find('[data-testid="new-issuer"]').text()).toContain('New issuer');
    issuers.unmount();
    const cluster = await render(IssuersView, { cluster: true });
    expect(cluster.find('[data-testid="new-issuer"]').text()).toContain('New cluster issuer');
    cluster.unmount();
  });

  it('certificate requests offer "From YAML"', async () => {
    const w = await render(CertificateRequestsView);
    expect(w.text()).toContain('From YAML');
    w.unmount();
  });
});
