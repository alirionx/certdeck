import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createVuetify } from 'vuetify';
import * as components from 'vuetify/components';
import * as directives from 'vuetify/directives';
import IssuerPicker from './IssuerPicker.vue';

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

afterEach(() => vi.unstubAllGlobals());

const issuer = (name: string, namespace: string) => ({
  name,
  namespace,
  kind: 'Issuer',
  type: 'CA',
  ready: 'Ready',
});

/** Regression: a slow response for an earlier namespace overwrote the newer one (FR-CERT-3). */
describe('IssuerPicker', () => {
  it('shows the issuers of the latest namespace even if responses arrive out of order', async () => {
    const pending = new Map<string, (r: Response) => void>();
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('clusterissuers'))
          return Promise.resolve(new Response(JSON.stringify({ items: [] })));
        return new Promise<Response>((resolve) => pending.set(url, resolve));
      }),
    );
    const w = mount(IssuerPicker, {
      props: { namespace: 'a', modelValue: { name: '', kind: 'Issuer', group: 'cert-manager.io' } },
      global: { plugins: [createVuetify({ components, directives })] },
    });
    await w.setProps({ namespace: 'b' });
    const urlOf = (ns: string) => [...pending.keys()].find((u) => u.endsWith(`namespace=${ns}`))!;
    pending.get(urlOf('b'))!(new Response(JSON.stringify({ items: [issuer('in-b', 'b')] })));
    await flushPromises();
    pending.get(urlOf('a'))!(new Response(JSON.stringify({ items: [issuer('in-a', 'a')] })));
    await flushPromises();

    const vm = w.vm as unknown as { $: { setupState: { items: { title: string }[] } } };
    expect(vm.$.setupState.items.map((i) => i.title)).toEqual(['in-b']);
    w.unmount();
  });
});
