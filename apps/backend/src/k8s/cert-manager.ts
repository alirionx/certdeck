import type { FastifyBaseLogger } from 'fastify';
import { REQUIRED_CERT_MANAGER_RESOURCES, RESOURCES } from '@certdeck/shared';
import type { CertManagerDetector, CertManagerState } from '../context.js';
import type { Kube } from './kube.js';

/**
 * FR-CM-1: checks via discovery that cert-manager's API groups and resources are served, on
 * startup and then periodically; FR-CM-2: the app leaves disabled mode without a restart.
 */
export class CertManagerDiscovery implements CertManagerDetector {
  private state: CertManagerState = { installed: false, missingResources: [] };
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<CertManagerState> | undefined;

  constructor(
    private readonly kube: Kube,
    private readonly opts: { namespace: string; intervalMs: number; log: FastifyBaseLogger },
  ) {}

  current(): CertManagerState {
    return this.state;
  }

  start(): Promise<CertManagerState> {
    this.timer = setInterval(() => void this.recheck(), this.opts.intervalMs);
    this.timer.unref();
    return this.recheck();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  recheck(): Promise<CertManagerState> {
    // Concurrent re-checks (button + timer) share one discovery run.
    this.running ??= this.check().finally(() => (this.running = undefined));
    return this.running;
  }

  private async check(): Promise<CertManagerState> {
    const served = new Map<string, string[] | undefined>();
    try {
      for (const t of REQUIRED_CERT_MANAGER_RESOURCES) {
        const { group, version } = RESOURCES[t];
        const gv = `${group}/${version}`;
        if (!served.has(gv)) served.set(gv, await this.kube.apiResources(group, version));
      }
    } catch (err) {
      // The API server is not reachable: keep the last known state instead of flapping.
      this.opts.log.warn({ err }, 'cert-manager discovery failed');
      return this.state;
    }
    const missingResources = REQUIRED_CERT_MANAGER_RESOURCES.filter((t) => {
      const { group, version, plural } = RESOURCES[t];
      return !served.get(`${group}/${version}`)?.includes(plural);
    }).map((t) => `${RESOURCES[t].plural}.${RESOURCES[t].group}`);
    const installed = missingResources.length === 0;
    let version: string | undefined;
    if (installed) {
      version = await this.kube
        .deploymentLabel(this.opts.namespace, 'cert-manager', 'app.kubernetes.io/version')
        .catch(() => undefined);
    }
    if (installed !== this.state.installed) {
      this.opts.log.info({ installed, missingResources, version }, 'cert-manager state changed');
    }
    this.state = {
      installed,
      ...(version ? { version } : {}),
      missingResources,
      checkedAt: new Date().toISOString(),
    };
    return this.state;
  }
}
