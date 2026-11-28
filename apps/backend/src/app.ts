import Fastify, { type FastifyBaseLogger } from 'fastify';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { AppContext } from './context.js';
import { registerAuth } from './auth/plugin.js';
import { registerCsrfGuard } from './http/csrf.js';
import { registerErrorHandler } from './http/errors.js';
import { registerStatic } from './http/static.js';
import { acmeRoutes } from './routes/acme.js';
import { authRoutes } from './routes/auth.js';
import { settingsRoutes } from './routes/settings.js';
import { userRoutes } from './routes/users.js';
import { caRoutes } from './routes/cas.js';
import { importRoutes } from './routes/import.js';
import { importedRoutes } from './routes/imported.js';
import { certificateRequestRoutes } from './routes/certificaterequests.js';
import { certificateRoutes } from './routes/certificates.js';
import { coreRoutes } from './routes/core.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { healthRoutes } from './routes/health.js';
import { clusterIssuerRoutes, issuerRoutes } from './routes/issuers.js';
import { systemRoutes } from './routes/system.js';
import { yamlRoutes } from './routes/yaml.js';

/** Upload limit per request (FR-IMP-5). */
export const BODY_LIMIT = 1024 * 1024;

export interface BuildOptions {
  /** A pino instance (main.ts); tests run without logging. */
  logger?: FastifyBaseLogger;
}

/** Builds the Fastify app; `main.ts` wires the real context, tests pass fakes. */
export async function buildApp(ctx: AppContext, opts: BuildOptions = {}) {
  const app = Fastify({
    ...(opts.logger ? { loggerInstance: opts.logger } : { logger: false }),
    bodyLimit: BODY_LIMIT,
    trustProxy: true,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandler(app);

  // NFR-SEC-2: no inline scripts. Vuetify and Monaco inject styles at runtime, so styles need
  // 'unsafe-inline'; Monaco's web workers are bundled files served from 'self'.
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'", 'data:'],
        workerSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        upgradeInsecureRequests: null,
      },
    },
    crossOriginEmbedderPolicy: false,
  });

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: { title: 'certdeck API', version: ctx.config.appVersion },
    },
    transform: jsonSchemaTransform,
  });
  if (ctx.config.apiDocsEnabled) {
    await app.register(swaggerUi, { routePrefix: '/api/docs' });
  }

  // FR-IMP-5: 1 MiB per request; uploads are small PEM files.
  await app.register(multipart, {
    limits: { fileSize: BODY_LIMIT, fieldSize: BODY_LIMIT, files: 3, fields: 20, parts: 25 },
  });
  registerCsrfGuard(app);
  await registerAuth(app, ctx);
  await app.register(healthRoutes(ctx));
  await app.register(
    async (api) => {
      await api.register(systemRoutes(ctx));
      await api.register(authRoutes(ctx));
      await api.register(userRoutes(ctx));
      await api.register(settingsRoutes(ctx));
      await api.register(coreRoutes(ctx));
      await api.register(dashboardRoutes(ctx));
      await api.register(certificateRoutes(ctx));
      await api.register(certificateRequestRoutes(ctx));
      await api.register(issuerRoutes(ctx));
      await api.register(clusterIssuerRoutes(ctx));
      await api.register(acmeRoutes(ctx));
      await api.register(yamlRoutes(ctx));
      await api.register(caRoutes(ctx));
      await api.register(importRoutes(ctx));
      await api.register(importedRoutes(ctx));
    },
    { prefix: '/api/v1' },
  );
  await registerStatic(app, ctx.config.staticDir);
  return app;
}
