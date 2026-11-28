import type { LoggerOptions } from 'pino';

/**
 * Paths pino removes from every log line (NFR-SEC-1). Request bodies are never logged by Fastify,
 * these paths cover objects we log ourselves and headers.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.currentPassword',
  '*.newPassword',
  '*.passphrase',
  '*.privateKey',
  '*.key',
  '*.token',
  '*.secret',
  '*.clientSecret',
  '*.data',
  '*.stringData',
  '*.session',
  '*.idt',
  '*.verifier',
  '*.code',
  'req.query.code',
  'req.query.state',
  'password',
  'passphrase',
  'privateKey',
  'token',
  'data',
  'stringData',
];

/** OAuth codes and state arrive in the callback URL; they must not reach the logs. */
export function redactUrl(url: string): string {
  return url.replace(
    /([?&](?:code|state|session_state|id_token|access_token)=)[^&#]*/g,
    '$1[redacted]',
  );
}

export function loggerOptions(level: string, pretty: boolean): LoggerOptions {
  return {
    level,
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    serializers: {
      req: (req: { method?: string; url?: string; ip?: string; id?: string }) => ({
        id: req.id,
        method: req.method,
        url: redactUrl(req.url ?? ''),
        remoteAddress: req.ip,
      }),
    },
    ...(pretty ? { transport: { target: 'pino-pretty', options: { singleLine: true } } } : {}),
  };
}
