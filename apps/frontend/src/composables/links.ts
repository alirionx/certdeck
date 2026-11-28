import type { RouteLocationRaw } from 'vue-router';

/** Route of a related object's detail page (FR-GEN-2), or undefined if certdeck has none. */
export function resourceRoute(
  kind: string,
  name: string,
  namespace?: string,
): RouteLocationRaw | undefined {
  const ns = namespace ?? '';
  switch (kind) {
    case 'Certificate':
      return { name: 'certificate', params: { ns, name } };
    case 'CertificateRequest':
      return { name: 'certificaterequest', params: { ns, name } };
    case 'Issuer':
      return { name: 'issuer', params: { ns, name } };
    case 'ClusterIssuer':
      return { name: 'clusterissuer', params: { name } };
    case 'Order':
      return { name: 'order', params: { ns, name } };
    case 'Challenge':
      return { name: 'challenge', params: { ns, name } };
    default:
      return undefined;
  }
}
