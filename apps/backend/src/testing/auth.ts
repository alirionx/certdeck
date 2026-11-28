import { randomBytes } from 'node:crypto';
import type * as client from 'openid-client';
import type { AppContext } from '../context.js';
import { OidcService, type OidcClaims, type OidcClient, type OidcFlow } from '../auth/oidc.js';
import { LoginLimiter } from '../auth/rate-limit.js';
import { UserStore } from '../auth/users.js';
import { Kube } from '../k8s/kube.js';
import { testConfig, testContext } from './context.js';
import { FakeKubeTransport } from './fake-kube.js';

/** A fake OIDC issuer: discovery always works and the code exchange returns `claims`. */
export class FakeOidcClient implements OidcClient {
  claims: OidcClaims = {
    iss: 'https://idp.test',
    sub: 'sub-1',
    preferred_username: 'jane',
    email: 'jane@corp.test',
    groups: ['devs'],
  };
  lastFlow?: OidcFlow;
  failDiscovery = false;
  config = {
    serverMetadata: () => ({
      issuer: 'https://idp.test',
      authorization_endpoint: 'https://idp.test/auth',
      end_session_endpoint: 'https://idp.test/logout',
    }),
  } as unknown as client.Configuration;

  async discover(): Promise<client.Configuration> {
    if (this.failDiscovery) throw new Error('unreachable');
    return this.config;
  }
  async authorizationUrl(
    _c: client.Configuration,
    redirectUri: string,
    scopes: string[],
    flow: OidcFlow,
  ) {
    this.lastFlow = flow;
    return `https://idp.test/auth?redirect_uri=${encodeURIComponent(redirectUri)}&scope=${scopes.join('+')}&state=${flow.state}`;
  }
  async exchange(_c: client.Configuration, url: URL, flow: OidcFlow) {
    if (url.searchParams.get('state') !== flow.state) throw new Error('state mismatch');
    return { claims: this.claims, idToken: 'id.token.test' };
  }
  endSessionUrl(_c: client.Configuration, idToken: string | undefined, post: string) {
    return `https://idp.test/logout?id_token_hint=${idToken}&post_logout_redirect_uri=${encodeURIComponent(post)}`;
  }
}

/** In-cluster context with auth enabled, a fake Kubernetes API and a fake OIDC issuer. */
export function authContext(env: NodeJS.ProcessEnv = {}, fake = new FakeKubeTransport()) {
  const config = testConfig({ AUTH_INSECURE_COOKIES: 'true', ...env }, 'in-cluster');
  const kube = new Kube(fake, config.watchNamespaces);
  const oidcClient = new FakeOidcClient();
  const users = new UserStore(kube, config.releaseNamespace);
  const oidc = new OidcService(kube, config.releaseNamespace, 'certdeck-oidc', oidcClient);
  const ctx: AppContext = testContext(
    {
      config,
      kube,
      auth: { users, oidc, limiter: new LoginLimiter(), sessionKey: randomBytes(32) },
    },
    fake,
  );
  return { ctx, fake, users, oidc, oidcClient };
}
