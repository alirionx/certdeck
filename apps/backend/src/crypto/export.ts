import { PassThrough } from 'node:stream';
import { ZipFile } from 'yazl';
import type { ExportFormat } from '@certdeck/shared';
import { parsePemBlocks, toPem } from './pem.js';

export interface ExportSource {
  namespace: string;
  name: string;
  /** Plain PEM text of the secret keys. */
  tlsCrt: string;
  tlsKey?: string;
  caCrt: string;
}

export interface ExportFile {
  filename: string;
  contentType: string;
  body: Buffer;
}

/** `tls.crt` plus `ca.crt` without duplicates: what most servers expect as full chain. */
export function fullChain(tlsCrt: string, caCrt: string): string {
  const seen = new Set<string>();
  return parsePemBlocks(tlsCrt + '\n' + caCrt)
    .filter((b) => b.label === 'CERTIFICATE')
    .filter((b) => {
      const k = b.der.toString('base64');
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((b) => toPem('CERTIFICATE', b.der))
    .join('');
}

const README = (s: ExportSource, withKey: boolean) => `certdeck export of ${s.namespace}/${s.name}
Created: ${new Date().toISOString()}

tls.crt        certificate followed by its intermediates
ca.crt         root / CA certificate(s), if known
fullchain.pem  tls.crt + ca.crt, e.g. for nginx ssl_certificate
${withKey ? 'tls.key        PRIVATE KEY (PKCS#8, unencrypted). Keep it secret and delete it after use.\n' : ''}`;

function zip(files: Record<string, string>): Promise<Buffer> {
  const z = new ZipFile();
  for (const [name, content] of Object.entries(files)) {
    // The key file is not world-readable when unpacked on Unix.
    z.addBuffer(Buffer.from(content, 'utf8'), name, {
      mode: name === 'tls.key' ? 0o100600 : 0o100644,
    });
  }
  z.end();
  const out = new PassThrough();
  const chunks: Buffer[] = [];
  return new Promise((resolve, reject) => {
    out.on('data', (c: Buffer) => chunks.push(c));
    out.on('end', () => resolve(Buffer.concat(chunks)));
    out.on('error', reject);
    z.outputStream.pipe(out);
  });
}

/** Builds the download for FR-EXP-1..5; the caller has already checked the key consent. */
export async function buildExport(
  s: ExportSource,
  format: ExportFormat,
  includeKey: boolean,
): Promise<ExportFile> {
  const base = `${s.namespace}_${s.name}`;
  const pem = (suffix: string, body: string, contentType = 'application/x-pem-file') => ({
    filename: `${base}.${suffix}`,
    contentType,
    body: Buffer.from(body, 'utf8'),
  });
  switch (format) {
    case 'tls.crt':
      return pem('tls.crt', s.tlsCrt);
    case 'ca.crt':
      return pem('ca.crt', s.caCrt);
    case 'fullchain.pem':
      return pem('fullchain.pem', fullChain(s.tlsCrt, s.caCrt));
    case 'tls.key':
      return pem('tls.key', s.tlsKey ?? '');
    case 'zip': {
      const files: Record<string, string> = {
        'tls.crt': s.tlsCrt,
        ...(s.caCrt ? { 'ca.crt': s.caCrt } : {}),
        'fullchain.pem': fullChain(s.tlsCrt, s.caCrt),
        ...(includeKey && s.tlsKey ? { 'tls.key': s.tlsKey } : {}),
      };
      files['README.txt'] = README(s, includeKey && !!s.tlsKey);
      return { filename: `${base}.zip`, contentType: 'application/zip', body: await zip(files) };
    }
  }
}
