import { loadConfig, type Config } from '../config/env.js';
import type { AppContext, CertManagerState } from '../context.js';

/** Config as in local mode with auth disabled, overridable per test. */
export function testConfig(env: NodeJS.ProcessEnv = {}, mode: Config['mode'] = 'local'): Config {
  return loadConfig({ LOG_LEVEL: 'fatal', ...env }, mode);
}

/** Context with fakes for everything that would talk to Kubernetes. */
export function testContext(overrides: Partial<AppContext> = {}): AppContext {
  let state: CertManagerState = { installed: true, version: 'v1.19.1', missingResources: [] };
  return {
    config: testConfig(),
    certManager: {
      current: () => state,
      recheck: async () => (state = { ...state, checkedAt: new Date(0).toISOString() }),
    },
    kubeReachable: async () => true,
    ...overrides,
  };
}
