import { ErrorCode, type ExportBody } from '@certdeck/shared';
import type { AppContext } from '../context.js';
import { buildExport, type ExportFile } from '../crypto/export.js';
import { fromBase64 } from '../crypto/pem.js';
import { parseCertificates } from '../crypto/x509.js';
import { AppError } from '../http/app-error.js';
import { notFound } from '../http/errors.js';

/**
 * FR-EXP-1..5: exports a TLS secret. Certificates only need no consent; the private key needs
 * `includeKey`, and a CA key additionally the typed resource name (`confirmName`). The check is
 * enforced here, not only in the UI.
 */
export async function exportSecret(
  ctx: AppContext,
  namespace: string,
  secretName: string,
  resourceName: string,
  body: ExportBody,
): Promise<ExportFile> {
  const secret = await ctx.kube.getSecret(namespace, secretName);
  if (!secret) throw notFound(`Secret ${namespace}/${secretName}`);
  const data = secret.data ?? {};
  const tlsCrt = fromBase64(data['tls.crt']);
  const caCrt = fromBase64(data['ca.crt']);
  const tlsKey = data['tls.key'] ? fromBase64(data['tls.key']) : undefined;
  const wantsKey = body.format === 'tls.key' || (body.format === 'zip' && body.includeKey === true);
  if (wantsKey) {
    if (!tlsKey)
      throw new AppError(400, ErrorCode.ValidationFailed, 'This secret has no private key');
    if (body.includeKey !== true) {
      throw new AppError(
        400,
        ErrorCode.ValidationFailed,
        'Exporting the private key needs includeKey: true',
      );
    }
    const isCA = parseCertificates(tlsCrt || caCrt)[0]?.isCA ?? false;
    if (isCA && body.confirmName !== resourceName) {
      throw new AppError(
        400,
        ErrorCode.ValidationFailed,
        `This is a CA key. Type the name "${resourceName}" to confirm the export.`,
      );
    }
  }
  if (!tlsCrt && body.format !== 'ca.crt') {
    // Trust secrets (imported without key) only have ca.crt.
    if (!caCrt)
      throw new AppError(400, ErrorCode.ValidationFailed, 'This secret contains no certificate');
  }
  return buildExport(
    {
      namespace,
      name: resourceName,
      tlsCrt: tlsCrt || caCrt,
      ...(tlsKey ? { tlsKey } : {}),
      caCrt,
    },
    body.format,
    wantsKey,
  );
}
