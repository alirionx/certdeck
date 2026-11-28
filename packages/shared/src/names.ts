import { z } from 'zod';

/** RFC 1123 subdomain as Kubernetes uses it for most object names. */
const DNS1123_SUBDOMAIN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/;
/** RFC 1123 label as Kubernetes uses it for namespaces. */
const DNS1123_LABEL = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

/** Returns true if `value` is a valid DNS-1123 subdomain (max. 253 characters). */
export function isDns1123Subdomain(value: string): boolean {
  return value.length > 0 && value.length <= 253 && DNS1123_SUBDOMAIN.test(value);
}

/** Returns true if `value` is a valid DNS-1123 label (max. 63 characters). */
export function isDns1123Label(value: string): boolean {
  return value.length > 0 && value.length <= 63 && DNS1123_LABEL.test(value);
}

/** Kubernetes object name (NFR-SEC-3). */
export const K8sNameSchema = z.string().refine(isDns1123Subdomain, {
  message: 'Must be a lowercase DNS-1123 name (a-z, 0-9, "-" and ".", max. 253 characters)',
});

/** Kubernetes namespace name (NFR-SEC-3). */
export const NamespaceSchema = z.string().refine(isDns1123Label, {
  message: 'Must be a lowercase DNS-1123 label (a-z, 0-9 and "-", max. 63 characters)',
});

/** Path params of namespaced resources. */
export const NamespacedParamsSchema = z.object({ ns: NamespaceSchema, name: K8sNameSchema });
/** Path params of cluster-scoped resources. */
export const ClusterParamsSchema = z.object({ name: K8sNameSchema });
