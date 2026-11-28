import pino from 'pino';
import { buildApp } from './app.js';
import { loadConfig } from './config/env.js';
import type { AppContext } from './context.js';
import { loggerOptions } from './logger.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = pino(loggerOptions(config.logLevel, config.logPretty));
  for (const w of config.warnings) logger.warn(w);
  logger.info(
    { mode: config.mode, authEnabled: config.authEnabled, version: config.appVersion },
    'starting certdeck',
  );

  // M0 skeleton: Kubernetes wiring follows in M1.
  const ctx: AppContext = {
    config,
    certManager: {
      current: () => ({ installed: false, missingResources: [] }),
      recheck: async () => ({ installed: false, missingResources: [] }),
    },
    kubeReachable: async () => true,
  };

  const app = await buildApp(ctx, { logger });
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
