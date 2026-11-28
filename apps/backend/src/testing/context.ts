import { loadConfig, type Config } from '../config/env.js';
import type { AppContext, CertManagerState } from '../context.js';
import { Kube } from '../k8s/kube.js';
import { FakeKubeTransport } from './fake-kube.js';

/** Config as in local mode with auth disabled, overridable per test. */
export function testConfig(env: NodeJS.ProcessEnv = {}, mode: Config['mode'] = 'local'): Config {
  return loadConfig({ LOG_LEVEL: 'fatal', ...env }, mode);
}

/** Context with an in-memory Kubernetes API (CLAUDE.md: route tests with a mocked wrapper). */
export function testContext(
  overrides: Partial<AppContext> = {},
  fake: FakeKubeTransport = new FakeKubeTransport(),
): AppContext & { fake: FakeKubeTransport } {
  let state: CertManagerState = { installed: true, version: 'v1.21.3', missingResources: [] };
  const config = overrides.config ?? testConfig();
  return {
    config,
    certManager: {
      current: () => state,
      recheck: async () => (state = { ...state, checkedAt: new Date(0).toISOString() }),
    },
    kube: new Kube(fake, config.watchNamespaces),
    kubeReachable: async () => true,
    fake,
    ...overrides,
  };
}
