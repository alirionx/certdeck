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
  'password',
  'passphrase',
  'privateKey',
  'token',
  'data',
  'stringData',
];

export function loggerOptions(level: string, pretty: boolean): LoggerOptions {
  return {
    level,
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    ...(pretty ? { transport: { target: 'pino-pretty', options: { singleLine: true } } } : {}),
  };
}
