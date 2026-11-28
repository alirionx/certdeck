import type { Config } from './config/env.js';

/** Result of the cert-manager discovery check (FR-CM-1). */
export interface CertManagerState {
  installed: boolean;
  version?: string;
  missingResources: string[];
  checkedAt?: string;
}

export interface CertManagerDetector {
  /** Last known state; never blocks. */
  current(): CertManagerState;
  /** Runs the discovery check now (FR-CM-2 "Re-check"). */
  recheck(): Promise<CertManagerState>;
}

/** Everything route plugins need; tests pass fakes (CLAUDE.md: mocked k8s wrapper). */
export interface AppContext {
  config: Config;
  certManager: CertManagerDetector;
  /** True if the Kubernetes API answers (readiness, FR-HELM-3). */
  kubeReachable: () => Promise<boolean>;
}
