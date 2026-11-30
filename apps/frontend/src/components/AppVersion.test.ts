import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import AppVersion from './AppVersion.vue';

const stubs = { 'router-link': { template: '<a><slot /></a>' } };

describe('AppVersion (FR-UI-8)', () => {
  it.each([
    ['0.1.1', 'certdeck v0.1.1'],
    ['0.0.0-dev', 'certdeck v0.0.0-dev'],
    ['main-abc123', 'certdeck main-abc123'],
  ])('shows %s as "%s"', (version, text) => {
    const w = mount(AppVersion, { props: { version }, global: { stubs } });
    expect(w.text()).toBe(text);
  });

  it('renders nothing before the status is loaded', () => {
    const w = mount(AppVersion, { global: { stubs } });
    expect(w.find('[data-testid="app-version"]').exists()).toBe(false);
  });
});
