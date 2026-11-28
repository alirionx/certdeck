import { existsSync } from 'node:fs';
import { z } from 'zod';
import type { RuntimeMode } from '@certdeck/shared';
import type { OidcPreset } from '../auth/oidc.js';
import { parseDuration } from './duration.js';

const SA_TOKEN_PATH = '/var/run/secrets/kubernetes.io/serviceaccount/token';

const bool = (fallback: boolean) =>
  z
    .enum(['true', 'false', '1', '0', 'yes', 'no', ''])
    .optional()
    .transform((v) => (v === undefined || v === '' ? fallback : ['true', '1', 'yes'].includes(v)));

const duration = (fallback: string) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      try {
        return parseDuration(v || fallback);
      } catch (err) {
        ctx.addIssue({ code: 'custom', message: (err as Error).message });
        return z.NEVER;
      }
    });

const list = z
  .string()
  .optional()
  .transform((v) =>
    (v ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

/** Environment variables (NFR-OPS-1); documented in docs/configuration.md. */
const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(8080),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  LOG_PRETTY: bool(false),
  APP_VERSION: z.string().default('0.0.0-dev'),
  STATIC_DIR: z.string().optional(),
  API_DOCS_ENABLED: bool(false),

  AUTH_MODE: z.enum(['auto', 'enabled', 'disabled']).default('auto'),
  AUTH_LOCAL_ENABLED: bool(true),
  AUTH_INSECURE_COOKIES: bool(false),
  AUTH_SESSION_TTL: duration('12h'),
  AUTH_SESSION_IDLE_TIMEOUT: duration('2h'),

  RELEASE_NAME: z.string().default('certdeck'),
  POD_NAMESPACE: z.string().default('certdeck'),
  BOOTSTRAP_ADMIN_SECRET: z.string().optional(),

  CLUSTER_RESOURCE_NAMESPACE: z.string().default('cert-manager'),
  CERT_MANAGER_NAMESPACE: z.string().default('cert-manager'),
  WATCH_NAMESPACES: list,
  EXPIRY_WARNING_DAYS: z.coerce.number().int().positive().default(30),
  CERT_MANAGER_CHECK_INTERVAL: duration('30s'),

  // OIDC preset from Helm values (ADR-0003).
  OIDC_PRESET_ENABLED: bool(false),
  OIDC_PRESET_DISPLAY_NAME: z.string().optional(),
  OIDC_PRESET_ISSUER_URL: z.string().optional(),
  OIDC_PRESET_CLIENT_ID: z.string().optional(),
  OIDC_PRESET_CLIENT_SECRET_NAME: z.string().optional(),
  OIDC_PRESET_CLIENT_SECRET_KEY: z.string().optional(),
  OIDC_PRESET_REDIRECT_URL: z.string().optional(),
  OIDC_PRESET_SCOPES: list,
  OIDC_PRESET_USERNAME_CLAIM: z.string().optional(),
  OIDC_PRESET_GROUPS_CLAIM: z.string().optional(),
  OIDC_PRESET_AUTO_PROVISION: bool(true),
  OIDC_PRESET_ALLOWED_GROUPS: list,
  OIDC_PRESET_ALLOWED_EMAIL_DOMAINS: list,
});

export interface Config {
  port: number;
  host: string;
  logLevel: string;
  logPretty: boolean;
  appVersion: string;
  staticDir: string | undefined;
  apiDocsEnabled: boolean;
  mode: RuntimeMode;
  authEnabled: boolean;
  auth: {
    localEnabled: boolean;
    insecureCookies: boolean;
    sessionTtlMs: number;
    idleTimeoutMs: number;
  };
  releaseName: string;
  releaseNamespace: string;
  bootstrapAdminSecret: string;
  sessionKeySecret: string;
  clusterResourceNamespace: string;
  /** Namespace of the cert-manager Deployment (version detection, FR-CM-1). */
  certManagerNamespace: string;
  /** Empty means all namespaces (FR-RBAC-1). */
  watchNamespaces: string[];
  expiryWarningDays: number;
  certManagerCheckIntervalMs: number;
  oidcPreset?: OidcPreset;
  /** Warnings to log once the logger exists. */
  warnings: string[];
}

/** Detects the execution mode (§3.1): in-cluster if the service account is mounted. */
export function detectMode(
  env: NodeJS.ProcessEnv,
  fileExists: (p: string) => boolean = existsSync,
): RuntimeMode {
  return env.KUBERNETES_SERVICE_HOST && fileExists(SA_TOKEN_PATH) ? 'in-cluster' : 'local';
}

/** Reads and validates the configuration; throws with all problems listed (fail fast). */
export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  mode: RuntimeMode = detectMode(env),
): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n  ${problems.join('\n  ')}`);
  }
  const e = parsed.data;
  const warnings: string[] = [];
  // FR-MODE-1: auto follows the mode; an explicit value overrides it.
  const authEnabled = e.AUTH_MODE === 'auto' ? mode === 'in-cluster' : e.AUTH_MODE === 'enabled';
  if (!authEnabled && mode === 'in-cluster') {
    warnings.push(
      'AUTH_MODE=disabled while running in-cluster: anyone who can reach the UI has full access to cert-manager resources and secrets',
    );
  }
  const watchNamespaces = e.WATCH_NAMESPACES.length
    ? [...new Set([...e.WATCH_NAMESPACES, e.CLUSTER_RESOURCE_NAMESPACE])]
    : [];
  return {
    port: e.PORT,
    host: e.HOST,
    logLevel: e.LOG_LEVEL,
    logPretty: e.LOG_PRETTY,
    appVersion: e.APP_VERSION,
    staticDir: e.STATIC_DIR,
    apiDocsEnabled: e.API_DOCS_ENABLED,
    mode,
    authEnabled,
    auth: {
      localEnabled: e.AUTH_LOCAL_ENABLED,
      insecureCookies: e.AUTH_INSECURE_COOKIES,
      sessionTtlMs: e.AUTH_SESSION_TTL,
      idleTimeoutMs: e.AUTH_SESSION_IDLE_TIMEOUT,
    },
    releaseName: e.RELEASE_NAME,
    releaseNamespace: e.POD_NAMESPACE,
    bootstrapAdminSecret: e.BOOTSTRAP_ADMIN_SECRET ?? `${e.RELEASE_NAME}-bootstrap-admin`,
    sessionKeySecret: `${e.RELEASE_NAME}-session-key`,
    clusterResourceNamespace: e.CLUSTER_RESOURCE_NAMESPACE,
    certManagerNamespace: e.CERT_MANAGER_NAMESPACE,
    watchNamespaces,
    expiryWarningDays: e.EXPIRY_WARNING_DAYS,
    certManagerCheckIntervalMs: e.CERT_MANAGER_CHECK_INTERVAL,
    ...(e.OIDC_PRESET_ENABLED && e.OIDC_PRESET_ISSUER_URL && e.OIDC_PRESET_CLIENT_ID
      ? {
          oidcPreset: {
            issuerURL: e.OIDC_PRESET_ISSUER_URL,
            clientID: e.OIDC_PRESET_CLIENT_ID,
            ...(e.OIDC_PRESET_DISPLAY_NAME ? { displayName: e.OIDC_PRESET_DISPLAY_NAME } : {}),
            ...(e.OIDC_PRESET_CLIENT_SECRET_NAME
              ? { clientSecretName: e.OIDC_PRESET_CLIENT_SECRET_NAME }
              : {}),
            ...(e.OIDC_PRESET_CLIENT_SECRET_KEY
              ? { clientSecretKey: e.OIDC_PRESET_CLIENT_SECRET_KEY }
              : {}),
            ...(e.OIDC_PRESET_REDIRECT_URL ? { redirectURL: e.OIDC_PRESET_REDIRECT_URL } : {}),
            scopes: e.OIDC_PRESET_SCOPES,
            ...(e.OIDC_PRESET_USERNAME_CLAIM
              ? { usernameClaim: e.OIDC_PRESET_USERNAME_CLAIM }
              : {}),
            ...(e.OIDC_PRESET_GROUPS_CLAIM ? { groupsClaim: e.OIDC_PRESET_GROUPS_CLAIM } : {}),
            autoProvision: e.OIDC_PRESET_AUTO_PROVISION,
            allowedGroups: e.OIDC_PRESET_ALLOWED_GROUPS,
            allowedEmailDomains: e.OIDC_PRESET_ALLOWED_EMAIL_DOMAINS,
          },
        }
      : {}),
    warnings,
  };
}
