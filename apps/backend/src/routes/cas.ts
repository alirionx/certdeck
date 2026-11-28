import { parseAllDocuments } from 'yaml';
import {
  BOOTSTRAP_CLUSTER_ISSUER,
  CaDetailSchema,
  CaListSchema,
  CaParamsSchema,
  CreateCaBodySchema,
  CreateCaResultSchema,
  KubeObjectSchema,
  LABELS,
  certificateSummary,
  issuerSummary,
  resourceByKind,
  type CaSummary,
  type CertificateSummary,
  type CreateCaResult,
  type IssuerSummary,
  type KubeObject,
  type ResourceType,
} from '@certdeck/shared';
import type { AppContext } from '../context.js';
import { isConflict } from '../k8s/errors.js';
import { AppError } from '../http/app-error.js';
import { badRequest, notFound, toErrorResponse } from '../http/errors.js';
import { requireCertManager } from '../http/guards.js';
import type { App } from '../http/types.js';
import { validateObject } from '../services/objects.js';
import { readSecretCertificates } from '../services/secrets.js';

const CA_KINDS: ResourceType[] = ['certificates', 'issuers', 'clusterissuers'];

/** Groups labelled objects into CAs (FR-CA-4). */
async function listCas(ctx: AppContext) {
  const sel = LABELS.ca;
  const [certs, issuers, clusterIssuers] = await Promise.all([
    ctx.kube.list('certificates', undefined, sel),
    ctx.kube.list('issuers', undefined, sel),
    ctx.kube.list('clusterissuers', undefined, sel),
  ]);
  const certSummaries = certs.map(certificateSummary);
  const cas: CaSummary[] = [];
  const issuerSummaries = [...clusterIssuers, ...issuers]
    .map(issuerSummary)
    .filter((i) => i.type === 'CA');
  for (const issuer of issuerSummaries) {
    const name = issuer.caGroup!;
    const cluster = issuer.kind === 'ClusterIssuer';
    const certNs = cluster ? ctx.config.clusterResourceNamespace : issuer.namespace;
    const certificate = certSummaries.find(
      (c) =>
        c.caGroup === name &&
        c.isCA &&
        c.namespace === certNs &&
        c.secretName === issuer.caSecretName,
    );
    cas.push(caSummary(name, cluster ? 'cluster' : issuer.namespace!, issuer, certificate));
  }
  return { cas, certSummaries, issuerSummaries };
}

function caSummary(
  name: string,
  scope: string,
  issuer: IssuerSummary | undefined,
  certificate: CertificateSummary | undefined,
): CaSummary {
  let type: CaSummary['type'] = 'unknown';
  let parent: CaSummary['parent'];
  if (certificate) {
    const ref = certificate.issuerRef;
    const selfSigned = ref.name === BOOTSTRAP_CLUSTER_ISSUER || ref.name === `${name}-selfsigned`;
    type = selfSigned ? 'root' : 'intermediate';
    if (!selfSigned) parent = { kind: ref.kind, name: ref.name };
  } else if (issuer) {
    type = 'imported';
  }
  return {
    name,
    scope,
    ...(issuer ? { issuer } : {}),
    ...(certificate ? { certificate } : {}),
    type,
    ...(parent ? { parent } : {}),
  };
}

/** Parses the reviewed YAML of the wizard: only Certificates and (Cluster)Issuers. */
function parseCaYaml(ctx: AppContext, text: string): { type: ResourceType; obj: KubeObject }[] {
  const out: { type: ResourceType; obj: KubeObject }[] = [];
  for (const [i, doc] of parseAllDocuments(text).entries()) {
    if (doc.errors.length) throw badRequest(`YAML document ${i + 1}: ${doc.errors[0]!.message}`);
    const value: unknown = doc.toJS();
    if (value == null) continue;
    const parsed = KubeObjectSchema.safeParse(value);
    const type = parsed.success
      ? resourceByKind(parsed.data.apiVersion, parsed.data.kind)
      : undefined;
    if (!parsed.success || !type || !CA_KINDS.includes(type)) {
      throw badRequest(
        `Document ${i + 1}: only Certificate, Issuer and ClusterIssuer are allowed here`,
      );
    }
    out.push({ type, obj: validateObject(ctx, type, parsed.data) });
  }
  if (!out.length) throw badRequest('The YAML contains no objects');
  if (out.length > 5) throw badRequest('At most 5 objects per CA');
  return out;
}

/** CA wizard (§5): create the object set, list and show CA groups. */
export function caRoutes(ctx: AppContext) {
  return async (app: App) => {
    app.addHook('preHandler', requireCertManager(ctx));

    app.post(
      '/cas',
      {
        schema: {
          tags: ['cas'],
          body: CreateCaBodySchema,
          response: { 200: CreateCaResultSchema },
        },
      },
      async (req) => {
        const items = parseCaYaml(ctx, req.body.yaml);
        const reused: CreateCaResult['reused'] = [];
        // The shared bootstrap ClusterIssuer is created on first use only (FR-CA-2).
        const todo: typeof items = [];
        for (const it of items) {
          if (it.type === 'clusterissuers' && it.obj.metadata.name === BOOTSTRAP_CLUSTER_ISSUER) {
            if (await ctx.kube.getOptional('clusterissuers', undefined, BOOTSTRAP_CLUSTER_ISSUER)) {
              reused.push({ kind: 'ClusterIssuer', name: BOOTSTRAP_CLUSTER_ISSUER });
              continue;
            }
          }
          todo.push(it);
        }
        for (const [i, it] of todo.entries()) {
          try {
            await ctx.kube.create(it.type, it.obj, { dryRun: true });
          } catch (err) {
            const { status, body } = toErrorResponse(err);
            throw new AppError(
              status,
              body.code,
              `${it.obj.kind} ${it.obj.metadata.name}: ${body.message}`,
              {
                document: i + 1,
              },
            );
          }
        }
        const created: CreateCaResult['created'] = [];
        if (!req.body.dryRun) {
          for (const it of todo) {
            try {
              await ctx.kube.create(it.type, it.obj);
            } catch (err) {
              // Another wizard run may have created the bootstrap issuer in the meantime.
              if (isConflict(err) && it.obj.metadata.name === BOOTSTRAP_CLUSTER_ISSUER) {
                reused.push({ kind: 'ClusterIssuer', name: BOOTSTRAP_CLUSTER_ISSUER });
                continue;
              }
              throw err;
            }
            created.push({
              kind: it.obj.kind,
              name: it.obj.metadata.name,
              ...(it.obj.metadata.namespace ? { namespace: it.obj.metadata.namespace } : {}),
            });
          }
        } else {
          created.push(
            ...todo.map((it) => ({
              kind: it.obj.kind,
              name: it.obj.metadata.name,
              ...(it.obj.metadata.namespace ? { namespace: it.obj.metadata.namespace } : {}),
            })),
          );
        }
        return { dryRun: req.body.dryRun, created, reused };
      },
    );

    app.get('/cas', { schema: { tags: ['cas'], response: { 200: CaListSchema } } }, async () => ({
      items: (await listCas(ctx)).cas.filter(
        (c) => c.scope === 'cluster' || ctx.kube.isNamespaceAllowed(c.scope),
      ),
    }));

    app.get(
      '/cas/:scope/:name',
      { schema: { tags: ['cas'], params: CaParamsSchema, response: { 200: CaDetailSchema } } },
      async (req) => {
        const { scope, name } = req.params;
        const { cas } = await listCas(ctx);
        const ca = cas.find((c) => c.scope === scope && c.name === name);
        if (!ca) throw notFound(`CA ${scope}/${name}`);
        const cluster = scope === 'cluster';
        const secretNs = cluster ? ctx.config.clusterResourceNamespace : scope;
        const issuerKind = cluster ? 'ClusterIssuer' : 'Issuer';
        const issuedCertificates = (
          await ctx.kube.list('certificates', cluster ? undefined : [scope])
        )
          .map(certificateSummary)
          .filter((c) => c.issuerRef.name === name && c.issuerRef.kind === issuerKind);
        let bootstrapIssuer: IssuerSummary | undefined;
        if (ca.type === 'root' && ca.certificate) {
          const ref = ca.certificate.issuerRef;
          const b = await ctx.kube.getOptional(
            ref.kind === 'ClusterIssuer' ? 'clusterissuers' : 'issuers',
            ref.kind === 'ClusterIssuer' ? undefined : scope,
            ref.name,
          );
          if (b) bootstrapIssuer = issuerSummary(b);
        }
        return {
          summary: ca,
          ...(bootstrapIssuer ? { bootstrapIssuer } : {}),
          ...(ca.issuer?.caSecretName
            ? { caSecret: await readSecretCertificates(ctx.kube, secretNs, ca.issuer.caSecretName) }
            : {}),
          issuedCertificates,
        };
      },
    );
  };
}
