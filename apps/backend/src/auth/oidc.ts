import * as client from 'openid-client';
import {
  ErrorCode,
  LABELS,
  MANAGED_BY_VALUE,
  OIDC_PROVIDER_NAME,
  type KubeObject,
  type OidcSettings,
  type OidcSettingsBody,
  type OidcTestResult,
} from '@certdeck/shared';
import { AppError } from '../http/app-error.js';
import { isConflict } from '../k8s/errors.js';
import type { Kube } from '../k8s/kube.js';

/** Claims certdeck reads from the ID token (FR-AUTH-22, FR-AUTH-23). */
export interface OidcClaims {
  iss: string;
  sub: string;
  [claim: string]: unknown;
}

export interface OidcFlow {
  state: string;
  nonce: string;
  verifier: string;
  redirect: string;
}

/** The parts of openid-client certdeck uses; tests replace it with a fake issuer. */
export interface OidcClient {
  discover(
    issuerURL: string,
    clientID: string,
    clientSecret?: string,
  ): Promise<client.Configuration>;
  authorizationUrl(
    config: client.Configuration,
    redirectUri: string,
    scopes: string[],
    flow: OidcFlow,
  ): Promise<string>;
  exchange(
    config: client.Configuration,
    callbackUrl: URL,
    flow: OidcFlow,
  ): Promise<{ claims: OidcClaims; idToken?: string }>;
  endSessionUrl(
    config: client.Configuration,
    idToken: string | undefined,
    postLogoutRedirectUri: string,
  ): string | undefined;
}

/** openid-client v6: Authorization Code + PKCE with state and nonce (FR-AUTH-20). */
export const openidClient: OidcClient = {
  async discover(issuerURL, clientID, clientSecret) {
    const url = new URL(issuerURL);
    // Plain HTTP is only accepted for local test issuers (e.g. Dex on localhost).
    const options =
      url.protocol === 'http:' ? { execute: [client.allowInsecureRequests] } : undefined;
    return client.discovery(url, clientID, clientSecret, undefined, options);
  },
  async authorizationUrl(config, redirectUri, scopes, flow) {
    const challenge = await client.calculatePKCECodeChallenge(flow.verifier);
    return client
      .buildAuthorizationUrl(config, {
        redirect_uri: redirectUri,
        scope: scopes.join(' '),
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state: flow.state,
        nonce: flow.nonce,
      })
      .toString();
  },
  async exchange(config, callbackUrl, flow) {
    const tokens = await client.authorizationCodeGrant(config, callbackUrl, {
      pkceCodeVerifier: flow.verifier,
      expectedState: flow.state,
      expectedNonce: flow.nonce,
      idTokenExpected: true,
    });
    const claims = tokens.claims() as OidcClaims | undefined;
    if (!claims) throw new Error('No ID token claims');
    return { claims, ...(tokens.id_token ? { idToken: tokens.id_token } : {}) };
  },
  endSessionUrl(config, idToken, postLogoutRedirectUri) {
    if (!config.serverMetadata().end_session_endpoint) return undefined;
    return client
      .buildEndSessionUrl(config, {
        post_logout_redirect_uri: postLogoutRedirectUri,
        ...(idToken ? { id_token_hint: idToken } : {}),
      })
      .toString();
  },
};

export const DEFAULT_OIDC_SETTINGS: OidcSettings = {
  enabled: false,
  displayName: 'Sign in with SSO',
  issuerURL: '',
  clientID: '',
  hasClientSecret: false,
  redirectURL: '',
  scopes: ['openid', 'profile', 'email'],
  usernameClaim: 'preferred_username',
  groupsClaim: 'groups',
  autoProvision: true,
  allowedGroups: [],
  allowedEmailDomains: [],
};

const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const strs = (v: unknown, d: string[] = []) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : d;

/** Env vars of the OIDC preset (ADR-0003). */
export interface OidcPreset {
  displayName?: string;
  issuerURL: string;
  clientID: string;
  clientSecretName?: string;
  clientSecretKey?: string;
  redirectURL?: string;
  scopes?: string[];
  usernameClaim?: string;
  groupsClaim?: string;
  autoProvision?: boolean;
  allowedGroups?: string[];
  allowedEmailDomains?: string[];
}

/**
 * The OIDCProvider `default` CR (§7.1) and its client secret; the UI is the source of truth
 * (FR-AUTH-24). Discovery results are cached briefly per issuer and client.
 */
export class OidcService {
  private cached?: { key: string; at: number; config: client.Configuration };

  constructor(
    private readonly kube: Kube,
    private readonly namespace: string,
    private readonly secretName: string,
    readonly client: OidcClient = openidClient,
    private readonly cacheMs = 5 * 60_000,
  ) {}

  private async read(): Promise<{
    settings: OidcSettings;
    secretRef?: { name: string; key: string };
    object?: KubeObject;
  }> {
    const o = await this.kube.getOptional('oidcproviders', this.namespace, OIDC_PROVIDER_NAME);
    if (!o) return { settings: DEFAULT_OIDC_SETTINGS };
    const s = (o.spec ?? {}) as Record<string, unknown>;
    const ref = (s.clientSecretRef ?? {}) as Record<string, unknown>;
    const secretRef =
      typeof ref.name === 'string' && ref.name
        ? { name: ref.name, key: str(ref.key, 'clientSecret') }
        : undefined;
    let hasClientSecret = false;
    if (secretRef) {
      const secret = await this.kube
        .getSecret(this.namespace, secretRef.name)
        .catch(() => undefined);
      hasClientSecret = !!secret?.data?.[secretRef.key];
    }
    const d = DEFAULT_OIDC_SETTINGS;
    return {
      object: o,
      ...(secretRef ? { secretRef } : {}),
      settings: {
        enabled: s.enabled === true,
        displayName: str(s.displayName, d.displayName),
        issuerURL: str(s.issuerURL),
        clientID: str(s.clientID),
        hasClientSecret,
        redirectURL: str(s.redirectURL),
        scopes: strs(s.scopes, d.scopes),
        usernameClaim: str(s.usernameClaim, d.usernameClaim),
        groupsClaim: str(s.groupsClaim, d.groupsClaim),
        autoProvision: s.autoProvision !== false,
        allowedGroups: strs(s.allowedGroups),
        allowedEmailDomains: strs(s.allowedEmailDomains),
      },
    };
  }

  async settings(): Promise<OidcSettings> {
    return (await this.read()).settings;
  }

  /** FR-AUTH-24: saves the settings; a new client secret is written to the referenced Secret. */
  async save(body: OidcSettingsBody): Promise<OidcSettings> {
    const current = await this.read();
    const secretRef = current.secretRef ?? { name: this.secretName, key: 'clientSecret' };
    if (body.clientSecret) {
      const existing = await this.kube.getSecret(this.namespace, secretRef.name);
      const secret = {
        metadata: {
          name: secretRef.name,
          namespace: this.namespace,
          labels: { [LABELS.managedBy]: MANAGED_BY_VALUE },
          ...(existing ? { resourceVersion: existing.metadata.resourceVersion } : {}),
        },
        type: 'Opaque',
        data: {
          ...(existing?.data ?? {}),
          [secretRef.key]: Buffer.from(body.clientSecret).toString('base64'),
        },
      };
      if (existing) await this.kube.replaceSecret(secret);
      else await this.kube.createSecret(secret);
    }
    const { clientSecret: _secret, ...settings } = body;
    void _secret;
    const obj: KubeObject = {
      apiVersion: 'certdeck.io/v1alpha1',
      kind: 'OIDCProvider',
      metadata: {
        ...(current.object?.metadata ?? {}),
        name: OIDC_PROVIDER_NAME,
        namespace: this.namespace,
        labels: {
          ...(current.object?.metadata.labels ?? {}),
          [LABELS.managedBy]: MANAGED_BY_VALUE,
        },
      },
      spec: { ...settings, clientSecretRef: secretRef },
    };
    delete (obj.metadata as Record<string, unknown>).managedFields;
    if (current.object) await this.kube.replace('oidcproviders', obj);
    else await this.kube.create('oidcproviders', obj);
    this.cached = undefined;
    return this.settings();
  }

  /** ADR-0003: creates the CR from Helm values once; never touches an existing one. */
  async applyPreset(p: OidcPreset): Promise<boolean> {
    if (await this.kube.getOptional('oidcproviders', this.namespace, OIDC_PROVIDER_NAME))
      return false;
    const d = DEFAULT_OIDC_SETTINGS;
    try {
      await this.kube.create('oidcproviders', {
        apiVersion: 'certdeck.io/v1alpha1',
        kind: 'OIDCProvider',
        metadata: {
          name: OIDC_PROVIDER_NAME,
          namespace: this.namespace,
          labels: { [LABELS.managedBy]: MANAGED_BY_VALUE },
        },
        spec: {
          enabled: true,
          displayName: p.displayName || d.displayName,
          issuerURL: p.issuerURL,
          clientID: p.clientID,
          ...(p.clientSecretName
            ? {
                clientSecretRef: {
                  name: p.clientSecretName,
                  key: p.clientSecretKey || 'clientSecret',
                },
              }
            : {}),
          ...(p.redirectURL ? { redirectURL: p.redirectURL } : {}),
          scopes: p.scopes?.length ? p.scopes : d.scopes,
          usernameClaim: p.usernameClaim || d.usernameClaim,
          groupsClaim: p.groupsClaim || d.groupsClaim,
          autoProvision: p.autoProvision ?? true,
          allowedGroups: p.allowedGroups ?? [],
          allowedEmailDomains: p.allowedEmailDomains ?? [],
        },
      });
      return true;
    } catch (err) {
      if (isConflict(err)) return false; // another replica was faster
      throw err;
    }
  }

  /** Enabled settings plus the discovered client configuration, or undefined if OIDC is off. */
  async active(): Promise<{ settings: OidcSettings; config: client.Configuration } | undefined> {
    const { settings, secretRef } = await this.read();
    if (!settings.enabled || !settings.issuerURL || !settings.clientID) return undefined;
    let clientSecret: string | undefined;
    if (secretRef) {
      const s = await this.kube.getSecret(this.namespace, secretRef.name);
      const v = s?.data?.[secretRef.key];
      if (v) clientSecret = Buffer.from(v, 'base64').toString('utf8');
    }
    const key = `${settings.issuerURL}|${settings.clientID}|${clientSecret ? 'secret' : 'public'}`;
    if (this.cached && this.cached.key === key && Date.now() - this.cached.at < this.cacheMs) {
      return { settings, config: this.cached.config };
    }
    try {
      const config = await this.client.discover(
        settings.issuerURL,
        settings.clientID,
        clientSecret,
      );
      this.cached = { key, at: Date.now(), config };
      return { settings, config };
    } catch (err) {
      throw new AppError(
        502,
        ErrorCode.KubernetesUnreachable,
        `OIDC discovery failed: ${(err as Error).message}`,
      );
    }
  }

  /** FR-AUTH-24 "Test discovery". */
  async test(issuerURL: string): Promise<OidcTestResult> {
    try {
      const config = await this.client.discover(issuerURL, 'certdeck-discovery-test');
      const m = config.serverMetadata();
      return {
        ok: true,
        issuer: m.issuer,
        ...(m.authorization_endpoint ? { authorizationEndpoint: m.authorization_endpoint } : {}),
        ...(m.end_session_endpoint ? { endSessionEndpoint: m.end_session_endpoint } : {}),
      };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }

  /** True if OIDC is enabled and discovery works ("enabled and working", FR-USR-4). */
  async working(): Promise<boolean> {
    try {
      return !!(await this.active());
    } catch {
      return false;
    }
  }
}

/** Maps a claim value to a DNS-1123 username (FR-AUTH-22). */
export function usernameFromClaim(value: string): string {
  const base = value
    .toLowerCase()
    .replace(/@.*$/, (m) => (m.length > 1 ? `-${m.slice(1).split('.')[0]}` : ''))
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56)
    .replace(/-+$/, '');
  return base || 'user';
}
