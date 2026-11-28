import {
  ANNOTATIONS,
  DashboardSchema,
  LABELS,
  certificateRequestSummary,
  certificateSummary,
  issuerSummary,
  type Dashboard,
  type ExpiringItem,
  type ProblemItem,
} from '@certdeck/shared';
import type { AppContext } from '../context.js';
import { requireCertManager } from '../http/guards.js';
import type { App } from '../http/types.js';

/**
 * §4.2 dashboard. One list call per resource type and no secret reads: expiry comes from
 * `status.notAfter` and the import annotations (NFR-PERF-1).
 */
export async function buildDashboard(ctx: AppContext, now = Date.now()): Promise<Dashboard> {
  const [certs, issuers, clusterIssuers, requests, imported] = await Promise.all([
    ctx.kube.list('certificates'),
    ctx.kube.list('issuers'),
    ctx.kube.list('clusterissuers'),
    ctx.kube.list('certificaterequests'),
    ctx.kube.listSecretMeta(undefined, { labelSelector: `${LABELS.imported}=true` }),
  ]);
  const certSummaries = certs.map(certificateSummary);
  const days = ctx.config.expiryWarningDays;
  const limit = now + days * 86_400_000;

  const expiring: ExpiringItem[] = [
    ...certSummaries
      .filter((c) => c.notAfter && Date.parse(c.notAfter) <= limit)
      .map((c) => ({
        source: 'certificate' as const,
        name: c.name,
        namespace: c.namespace ?? '',
        notAfter: c.notAfter!,
        secretName: c.secretName,
        ...(c.commonName ? { subject: c.commonName } : {}),
      })),
    ...imported
      .filter((s) => {
        const na = s.annotations[ANNOTATIONS.notAfter];
        return na && Date.parse(na) <= limit;
      })
      .map((s) => ({
        source: 'imported' as const,
        name: s.name,
        namespace: s.namespace,
        notAfter: s.annotations[ANNOTATIONS.notAfter]!,
        ...(s.annotations[ANNOTATIONS.subject]
          ? { subject: s.annotations[ANNOTATIONS.subject] }
          : {}),
      })),
  ].sort((a, b) => a.notAfter.localeCompare(b.notAfter));

  const problems: ProblemItem[] = [
    ...certSummaries.map((c) => ({ kind: 'Certificate' as const, s: c })),
    ...issuers.map((i) => ({ kind: 'Issuer' as const, s: issuerSummary(i) })),
    ...clusterIssuers.map((i) => ({ kind: 'ClusterIssuer' as const, s: issuerSummary(i) })),
  ]
    .filter(({ s }) => s.ready !== 'Ready')
    .map(({ kind, s }) => ({
      kind,
      name: s.name,
      ...(s.namespace ? { namespace: s.namespace } : {}),
      ready: s.ready,
      ...(s.readyReason ? { reason: s.readyReason } : {}),
      ...(s.readyMessage ? { message: s.readyMessage } : {}),
    }));

  const ready = certSummaries.filter((c) => c.ready === 'Ready').length;
  return {
    certificates: { total: certSummaries.length, ready, notReady: certSummaries.length - ready },
    issuers: issuers.length,
    clusterIssuers: clusterIssuers.length,
    pendingRequests: requests
      .map(certificateRequestSummary)
      .filter((r) => r.approval === 'Pending' && r.ready !== 'Ready').length,
    expiringSoon: expiring,
    problems,
    expiryWarningDays: days,
  };
}

export function dashboardRoutes(ctx: AppContext) {
  return async (app: App) => {
    app.addHook('preHandler', requireCertManager(ctx));
    app.get(
      '/dashboard',
      { schema: { tags: ['dashboard'], response: { 200: DashboardSchema } } },
      async () => buildDashboard(ctx),
    );
  };
}
