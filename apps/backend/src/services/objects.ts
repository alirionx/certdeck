import {
  ErrorCode,
  RESOURCES,
  isDns1123Label,
  isDns1123Subdomain,
  type KubeObject,
  type ResourceType,
} from '@certdeck/shared';
import type { AppContext } from '../context.js';
import { AppError } from '../http/app-error.js';
import { badRequest } from '../http/errors.js';
import { assertNamespaceAllowed } from '../http/guards.js';

/**
 * Checks an object posted for `type` before it goes to Kubernetes: apiVersion/kind match, names
 * are DNS-1123 (NFR-SEC-3), namespaced objects have an allowed namespace, and path params match.
 */
export function validateObject(
  ctx: AppContext,
  type: ResourceType,
  obj: KubeObject,
  path: { ns?: string; name?: string } = {},
): KubeObject {
  const def = RESOURCES[type];
  if (obj.apiVersion !== `${def.group}/${def.version}` || obj.kind !== def.kind) {
    throw badRequest(
      `Expected ${def.group}/${def.version} ${def.kind}, got ${obj.apiVersion} ${obj.kind}`,
    );
  }
  const { name, namespace } = obj.metadata;
  if (!isDns1123Subdomain(name)) throw badRequest(`Invalid name "${name}" (DNS-1123)`);
  if (def.namespaced) {
    if (!namespace || !isDns1123Label(namespace))
      throw badRequest('metadata.namespace is required');
    assertNamespaceAllowed(ctx, namespace);
  } else if (namespace) {
    throw badRequest(`${def.kind} is cluster-scoped and must not have a namespace`);
  }
  if (path.name !== undefined && path.name !== name)
    throw badRequest('metadata.name does not match the URL');
  if (path.ns !== undefined && path.ns !== namespace)
    throw badRequest('metadata.namespace does not match the URL');
  // Status is owned by cert-manager; never write it through the spec endpoints.
  const { status: _status, ...rest } = obj;
  void _status;
  const meta = { ...rest.metadata } as Record<string, unknown>;
  delete meta.managedFields;
  return { ...rest, metadata: meta as KubeObject['metadata'] };
}

interface Condition {
  type: string;
  status: string;
  reason?: string;
  message?: string;
  lastTransitionTime?: string;
  observedGeneration?: number;
}

const conditionsOf = (o: KubeObject): Condition[] =>
  Array.isArray(o.status?.conditions) ? (o.status.conditions as Condition[]) : [];

/**
 * FR-CERT-5: like `cmctl renew`, sets the Issuing condition through the status subresource.
 * The resourceVersion in the patch makes it an optimistic update.
 */
export async function renewCertificate(ctx: AppContext, ns: string, name: string): Promise<void> {
  const cert = await ctx.kube.get('certificates', ns, name);
  const conditions = conditionsOf(cert);
  if (conditions.some((c) => c.type === 'Issuing' && c.status === 'True')) {
    throw new AppError(409, ErrorCode.Conflict, 'The certificate is already being issued');
  }
  const issuing: Condition = {
    type: 'Issuing',
    status: 'True',
    reason: 'ManuallyTriggered',
    message: 'Certificate re-issuance manually triggered',
    lastTransitionTime: new Date().toISOString(),
    ...(cert.metadata.generation ? { observedGeneration: cert.metadata.generation } : {}),
  };
  await ctx.kube.patchStatus('certificates', ns, name, {
    metadata: { resourceVersion: cert.metadata.resourceVersion },
    status: { conditions: [...conditions.filter((c) => c.type !== 'Issuing'), issuing] },
  });
}

/** FR-CR-3: like `cmctl approve/deny`, sets the Approved or Denied condition. */
export async function decideRequest(
  ctx: AppContext,
  ns: string,
  name: string,
  decision: 'Approved' | 'Denied',
  reason: string,
  message: string,
): Promise<void> {
  const cr = await ctx.kube.get('certificaterequests', ns, name);
  const conditions = conditionsOf(cr);
  const decided = conditions.find(
    (c) => (c.type === 'Approved' || c.type === 'Denied') && c.status === 'True',
  );
  if (decided) {
    throw new AppError(
      409,
      ErrorCode.Conflict,
      `The request has already been ${decided.type.toLowerCase()}`,
    );
  }
  await ctx.kube.patchStatus('certificaterequests', ns, name, {
    metadata: { resourceVersion: cr.metadata.resourceVersion },
    status: {
      conditions: [
        ...conditions,
        {
          type: decision,
          status: 'True',
          reason,
          message,
          lastTransitionTime: new Date().toISOString(),
        },
      ],
    },
  });
}
