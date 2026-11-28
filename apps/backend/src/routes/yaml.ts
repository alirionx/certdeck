import { parseAllDocuments } from 'yaml';
import {
  KubeObjectSchema,
  RESOURCES,
  YAML_KINDS,
  YamlApplyBodySchema,
  YamlApplyResultSchema,
  resourceByKind,
  type KubeObject,
  type ResourceType,
  type YamlApplyResult,
} from '@certdeck/shared';
import type { AppContext } from '../context.js';
import { AppError } from '../http/app-error.js';
import { badRequest, toErrorResponse } from '../http/errors.js';
import { requireCertManager } from '../http/guards.js';
import type { App } from '../http/types.js';
import { validateObject } from '../services/objects.js';

const MAX_DOCUMENTS = 20;

/** Parses multi-document YAML into validated objects of the kinds YAML may create. */
export function parseManifests(
  ctx: AppContext,
  text: string,
): { type: ResourceType; obj: KubeObject }[] {
  const docs = parseAllDocuments(text, { prettyErrors: true });
  const out: { type: ResourceType; obj: KubeObject }[] = [];
  for (const [i, doc] of docs.entries()) {
    if (doc.errors.length) {
      throw badRequest(`YAML document ${i + 1}: ${doc.errors[0]!.message}`);
    }
    const value: unknown = doc.toJS();
    if (value === null || value === undefined) continue; // empty document, e.g. trailing ---
    const parsed = KubeObjectSchema.safeParse(value);
    if (!parsed.success) {
      throw badRequest(
        `Document ${i + 1} is not a Kubernetes object (apiVersion, kind and metadata.name are required)`,
      );
    }
    const type = resourceByKind(parsed.data.apiVersion, parsed.data.kind);
    if (!type || !YAML_KINDS.includes(type)) {
      const allowed = YAML_KINDS.map((t) => RESOURCES[t].kind).join(', ');
      throw badRequest(
        `Document ${i + 1}: ${parsed.data.kind} is not supported here (allowed: ${allowed})`,
      );
    }
    out.push({ type, obj: validateObject(ctx, type, parsed.data) });
  }
  if (!out.length) throw badRequest('The YAML contains no objects');
  if (out.length > MAX_DOCUMENTS) throw badRequest(`At most ${MAX_DOCUMENTS} objects per request`);
  return out;
}

/**
 * FR-GEN-3 / FR-GEN-4: create from YAML or replace (Edit YAML). Every object is first validated by
 * the API server with `dryRun=All` (CRD schema and cert-manager webhooks); only if all pass are
 * they written, so a multi-document apply does not stop half-way on a validation error.
 */
export function yamlRoutes(ctx: AppContext) {
  return async (app: App) => {
    app.addHook('preHandler', requireCertManager(ctx));
    app.post(
      '/yaml/apply',
      {
        schema: {
          tags: ['yaml'],
          body: YamlApplyBodySchema,
          response: { 200: YamlApplyResultSchema },
        },
      },
      async (req) => {
        const { yaml, dryRun, mode } = req.body;
        const items = parseManifests(ctx, yaml);
        if (mode === 'replace' && items.length !== 1)
          throw badRequest('Edit YAML expects exactly one object');
        const write = (it: (typeof items)[number], dry: boolean) =>
          mode === 'replace'
            ? ctx.kube.replace(it.type, it.obj, { dryRun: dry })
            : ctx.kube.create(it.type, it.obj, { dryRun: dry });
        for (const [i, it] of items.entries()) {
          try {
            await write(it, true);
          } catch (err) {
            const { status, body } = toErrorResponse(err);
            throw new AppError(
              status,
              body.code,
              `${it.obj.kind} ${it.obj.metadata.name}: ${body.message}`,
              {
                document: i + 1,
                ...(body.details && typeof body.details === 'object' ? body.details : {}),
              },
            );
          }
        }
        if (!dryRun) for (const it of items) await write(it, false);
        const result: YamlApplyResult = {
          dryRun,
          results: items.map((it) => ({
            kind: it.obj.kind,
            name: it.obj.metadata.name,
            ...(it.obj.metadata.namespace ? { namespace: it.obj.metadata.namespace } : {}),
            action: mode === 'replace' ? 'replaced' : 'created',
          })),
        };
        return result;
      },
    );
  };
}
