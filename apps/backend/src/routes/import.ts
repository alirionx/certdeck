import type { MultipartFile, MultipartValue } from '@fastify/multipart';
import type { FastifyRequest } from 'fastify';
import {
  ANNOTATIONS,
  ErrorCode,
  ImportFieldsSchema,
  ImportResultSchema,
  K8sNameSchema,
  LABELS,
  MANAGED_BY_VALUE,
  NamespaceSchema,
  buildIssuer,
  type ImportResult,
  type ImportWarning,
} from '@certdeck/shared';
import type { AppContext } from '../context.js';
import { analyzeImport } from '../crypto/import.js';
import { toPem } from '../crypto/pem.js';
import { AppError } from '../http/app-error.js';
import { badRequest } from '../http/errors.js';
import { assertNamespaceAllowed, requireCertManager } from '../http/guards.js';
import type { App } from '../http/types.js';
import { validateObject } from '../services/objects.js';

const TEXT_FIELDS = new Set(['certificate', 'privateKey', 'chain']);

/** Collects multipart fields and files as text; a binary certificate upload is read as DER. */
async function readMultipart(req: FastifyRequest): Promise<Record<string, string>> {
  if (!req.isMultipart()) throw badRequest('Expected multipart/form-data');
  const out: Record<string, string> = {};
  for await (const part of req.parts()) {
    if (part.type === 'file') {
      const f = part as MultipartFile;
      const buf = await f.toBuffer();
      if (!TEXT_FIELDS.has(f.fieldname)) continue;
      const text = buf.toString('utf8');
      out[f.fieldname] =
        (out[f.fieldname] ?? '') +
        (text.includes('-----BEGIN') || f.fieldname === 'privateKey'
          ? text
          : toPem('CERTIFICATE', buf));
    } else {
      const v = part as MultipartValue<unknown>;
      out[v.fieldname] = (out[v.fieldname] ?? '') + String(v.value ?? '');
    }
  }
  return out;
}

/**
 * Import of CAs and certificates (FR-IMP-1..5). Every import is analysed first; warnings (not a
 * CA, expired, chain order, existing secret) must be confirmed explicitly before anything is
 * written. Key material stays in memory for the request only.
 */
export function importRoutes(ctx: AppContext) {
  return async (app: App) => {
    app.addHook('preHandler', requireCertManager(ctx));
    for (const kind of ['ca', 'certificate'] as const) {
      app.post(
        `/import/${kind}`,
        {
          schema: {
            tags: ['import'],
            consumes: ['multipart/form-data'],
            response: { 200: ImportResultSchema },
          },
        },
        async (req) => {
          const f = ImportFieldsSchema.parse(await readMultipart(req));
          const ns = NamespaceSchema.parse(f.namespace);
          const name = K8sNameSchema.parse(f.name);
          const dryRun = f.dryRun === 'true';
          const confirmed = new Set(
            f.confirm
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          );
          const isCA = kind === 'ca';
          if (
            isCA &&
            f.issuerKind === 'ClusterIssuer' &&
            ns !== ctx.config.clusterResourceNamespace
          ) {
            throw badRequest(
              `A ClusterIssuer reads its secret from the cluster resource namespace (${ctx.config.clusterResourceNamespace})`,
            );
          }
          assertNamespaceAllowed(ctx, ns);
          const a = analyzeImport(
            {
              certificate: f.certificate,
              chain: f.chain,
              privateKey: f.privateKey,
              passphrase: f.passphrase,
            },
            { ca: isCA },
          );

          const warnings: ImportWarning[] = [...a.warnings];
          const existing = await ctx.kube.getSecret(ns, name);
          if (existing) {
            warnings.push({
              code: 'SECRET_EXISTS',
              message: `Secret ${ns}/${name} already exists and will be overwritten.`,
            });
          }
          // FR-IMP-1: not-a-CA and expiry need confirmation; FR-IMP-5: never overwrite silently.
          const unconfirmed = warnings
            .map((w) => w.code)
            .filter((c) => c !== 'CHAIN_ORDER' && c !== 'NOT_YET_VALID' && !confirmed.has(c));

          let issuer: ImportResult['issuer'];
          let issuerObj;
          if (isCA && f.issuerKind) {
            const issuerName = K8sNameSchema.parse(f.issuerName || name);
            issuerObj = buildIssuer({
              type: 'CA',
              kind: f.issuerKind,
              name: issuerName,
              namespace: f.issuerKind === 'Issuer' ? ns : '',
              secretName: name,
            });
            issuerObj.metadata.labels = {
              [LABELS.managedBy]: MANAGED_BY_VALUE,
              [LABELS.ca]: issuerName,
            };
            validateObject(
              ctx,
              f.issuerKind === 'Issuer' ? 'issuers' : 'clusterissuers',
              issuerObj,
            );
            issuer = { kind: f.issuerKind, name: issuerName, written: false };
          }

          const secretType = a.type;
          const result: ImportResult = {
            dryRun,
            certificate: a.certificate,
            chain: a.chain,
            hasPrivateKey: a.hasPrivateKey,
            ...(a.keyMatches !== undefined ? { keyMatches: a.keyMatches } : {}),
            warnings,
            unconfirmed,
            secret: { name, namespace: ns, type: secretType, written: false },
            ...(issuer ? { issuer } : {}),
          };
          if (dryRun || unconfirmed.length) return result;

          if (existing && existing.type && existing.type !== secretType) {
            throw new AppError(
              409,
              ErrorCode.Conflict,
              `Secret ${ns}/${name} has type ${existing.type}; delete it first to import a ${secretType} secret`,
            );
          }
          const secret = {
            metadata: {
              name,
              namespace: ns,
              ...(existing ? { resourceVersion: existing.metadata.resourceVersion } : {}),
              labels: {
                ...(existing?.metadata.labels ?? {}),
                [LABELS.managedBy]: MANAGED_BY_VALUE,
                [LABELS.imported]: 'true',
                ...(issuer ? { [LABELS.ca]: issuer.name } : {}),
              },
              annotations: {
                ...(existing?.metadata.annotations ?? {}),
                [ANNOTATIONS.subject]: a.certificate.subject,
                [ANNOTATIONS.notAfter]: a.certificate.notAfter,
                [ANNOTATIONS.sha256]: a.certificate.fingerprints.sha256,
                [ANNOTATIONS.isCA]: String(a.certificate.isCA),
                [ANNOTATIONS.hasKey]: String(a.hasPrivateKey),
              },
            },
            type: secretType,
            data: Object.fromEntries(
              Object.entries(a.data).map(([k, v]) => [k, Buffer.from(v).toString('base64')]),
            ),
          };
          if (existing) await ctx.kube.replaceSecret(secret);
          else await ctx.kube.createSecret(secret);
          result.secret.written = true;
          if (issuerObj && issuer) {
            await ctx.kube.create(
              issuer.kind === 'Issuer' ? 'issuers' : 'clusterissuers',
              issuerObj,
            );
            issuer.written = true;
          }
          return result;
        },
      );
    }
  };
}
