/** Header every mutating API request must carry (FR-AUTH-33, CSRF protection). */
export const CSRF_HEADER = 'X-Requested-With';
/** Required value of {@link CSRF_HEADER}. */
export const CSRF_HEADER_VALUE = 'certdeck';

/** API group of the app's own CRDs (§7.1). */
export const CERTDECK_GROUP = 'certdeck.io';
export const CERTDECK_VERSION = 'v1alpha1';

/** Labels and annotations the app sets on objects it creates (FR-CA-4, FR-IMP-3). */
export const LABELS = {
  managedBy: 'app.kubernetes.io/managed-by',
  ca: 'certdeck.io/ca',
  imported: 'certdeck.io/imported',
} as const;
export const MANAGED_BY_VALUE = 'certdeck';

export const ANNOTATIONS = {
  subject: 'certdeck.io/subject',
  notAfter: 'certdeck.io/not-after',
  sha256: 'certdeck.io/sha256-fingerprint',
  isCA: 'certdeck.io/is-ca',
  hasKey: 'certdeck.io/has-key',
} as const;

/** Name of the shared bootstrap ClusterIssuer of the CA wizard (FR-CA-2). */
export const BOOTSTRAP_CLUSTER_ISSUER = 'certdeck-selfsigned';

/** Marks the user created from the bootstrap secret (FR-BOOT-3 hint). */
export const BOOTSTRAP_USER_ANNOTATION = 'certdeck.io/bootstrap';
/** Name of the singleton OIDCProvider (§7.1). */
export const OIDC_PROVIDER_NAME = 'default';
