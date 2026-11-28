import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

/**
 * FR-IMG-2: serves the built SPA. Unknown non-API GET paths fall back to index.html so client-side
 * routes survive a reload; /api paths keep their JSON 404.
 */
export async function registerStatic(app: FastifyInstance, dir: string | undefined): Promise<void> {
  if (!dir) return;
  const root = resolve(dir);
  if (!existsSync(resolve(root, 'index.html'))) {
    app.log.warn({ root }, 'STATIC_DIR has no index.html; the UI is not served');
    return;
  }
  await app.register(fastifyStatic, {
    root,
    wildcard: false,
    // Hashed assets can be cached forever; index.html must always be revalidated.
    setHeaders: (reply, path) => {
      reply.header(
        'Cache-Control',
        path.endsWith('index.html') ? 'no-cache' : 'public, max-age=31536000, immutable',
      );
    },
  });
  app.get('/*', { schema: { hide: true } }, async (req, reply) => {
    const path = req.url.split('?')[0] ?? '/';
    if (path.startsWith('/api/') || path === '/api') {
      return reply.callNotFound();
    }
    // A missing file with an extension (e.g. an old asset hash) is a real 404, not the SPA.
    if (/\.[a-z0-9]+$/i.test(path)) return reply.callNotFound();
    reply.header('Cache-Control', 'no-cache');
    return reply.sendFile('index.html');
  });
}
