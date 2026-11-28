import pino from 'pino';
import { buildApp } from './app.js';
import { loadConfig } from './config/env.js';
import type { AppContext } from './context.js';
import { bootstrapAdmin } from './auth/bootstrap.js';
import { OidcService } from './auth/oidc.js';
import { LoginLimiter } from './auth/rate-limit.js';
import { ensureSessionKey } from './auth/session-key.js';
import { UserStore } from './auth/users.js';
import { CertManagerDiscovery } from './k8s/cert-manager.js';
import { Kube } from './k8s/kube.js';
import { KubeRestClient } from './k8s/rest.js';
import { loggerOptions } from './logger.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = pino(loggerOptions(config.logLevel, config.logPretty));
  for (const w of config.warnings) logger.warn(w);
  logger.info(
    { mode: config.mode, authEnabled: config.authEnabled, version: config.appVersion },
    'starting certdeck',
  );

  const rest = KubeRestClient.fromEnvironment(config.mode === 'in-cluster');
  logger.info({ server: rest.serverUrl }, 'using Kubernetes API');
  const kube = new Kube(rest, config.watchNamespaces);
  const certManager = new CertManagerDiscovery(kube, {
    namespace: config.certManagerNamespace,
    intervalMs: config.certManagerCheckIntervalMs,
    log: logger,
  });
  const ctx: AppContext = {
    config,
    certManager,
    kube,
    kubeReachable: () => kube.ping().catch(() => false),
  };
  if (config.authEnabled) {
    // §7: users, sessions and OIDC live in the release namespace.
    const ns = config.releaseNamespace;
    const users = new UserStore(kube, ns);
    const oidc = new OidcService(kube, ns, `${config.releaseName}-oidc`);
    const sessionKey = await ensureSessionKey(kube, ns, config.sessionKeySecret);
    ctx.auth = { users, oidc, limiter: new LoginLimiter(), sessionKey };
    await bootstrapAdmin(kube, users, config, logger);
    if (config.oidcPreset && (await oidc.applyPreset(config.oidcPreset))) {
      logger.info('created OIDCProvider from the Helm preset');
    }
  }
  const initial = await certManager.start();
  logger.info(
    initial,
    initial.installed ? 'cert-manager detected' : 'cert-manager not found: disabled mode',
  );

  const app = await buildApp(ctx, { logger });
  app.addHook('onClose', async () => certManager.stop());
  await app.listen({ port: config.port, host: config.host });

  // NFR-OPS-1: graceful shutdown; in-flight requests finish, then the process exits.
  let closing = false;
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      if (closing) return;
      closing = true;
      logger.info({ signal }, 'shutting down');
      app.close().then(
        () => process.exit(0),
        (err: unknown) => {
          logger.error({ err }, 'shutdown failed');
          process.exit(1);
        },
      );
    });
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
