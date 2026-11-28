import pino from 'pino';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import { bootstrapAdmin } from '../auth/bootstrap.js';
import { ensureSessionKey } from '../auth/session-key.js';
import { generatePassword, hashPassword, verifyPassword } from '../auth/passwords.js';
import { LoginLimiter } from '../auth/rate-limit.js';
import { usernameFromClaim } from '../auth/oidc.js';
import { redactUrl } from '../logger.js';
import { authContext } from '../testing/auth.js';
import { testConfig, testContext } from '../testing/context.js';
import { FakeKubeTransport, SECRETS } from '../testing/fake-kube.js';

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.useRealTimers();
});
const H = { 'x-requested-with': 'certdeck' };
const USERS = '/apis/certdeck.io/v1alpha1/users';
const log = pino({ level: 'silent' });
const PW = 'correct-horse-battery';

async function start(env: NodeJS.ProcessEnv = {}) {
  const a = authContext(env);
  await a.users.createLocal({ username: 'alice', password: PW });
  app = await buildApp(a.ctx);
  return { app, ...a };
}

function cookieOf(res: { cookies: { name: string; value: string }[] }): Record<string, string> {
  const c = res.cookies.find((x) => x.name === 'certdeck_session');
  return c ? { certdeck_session: c.value } : {};
}

async function login(a: App, username = 'alice', password = PW) {
  return a.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: H,
    payload: { username, password },
  });
}

describe('passwords and limiter', () => {
  it('hashes with argon2id and generates passwords (FR-AUTH-1, FR-BOOT-2)', async () => {
    const h = await hashPassword('a-long-password');
    expect(h).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(h, 'a-long-password')).toBe(true);
    expect(await verifyPassword(h, 'wrong')).toBe(false);
    expect(await verifyPassword('garbage', 'x')).toBe(false);
    expect(generatePassword()).toMatch(/^[A-Za-z0-9]{24}$/);
  });

  it('limits 10 failures per IP + username per 15 minutes (FR-AUTH-10)', () => {
    let now = 0;
    const l = new LoginLimiter(10, 15 * 60_000, () => now);
    for (let i = 0; i < 10; i++) l.fail('1.2.3.4', 'Alice');
    expect(l.blockedFor('1.2.3.4', 'alice')).toBe(900);
    expect(l.blockedFor('1.2.3.5', 'alice')).toBe(0);
    now = 15 * 60_000 + 1;
    expect(l.blockedFor('1.2.3.4', 'alice')).toBe(0);
    l.fail('1.2.3.4', 'bob');
    l.succeed('1.2.3.4', 'bob');
    expect(l.blockedFor('1.2.3.4', 'bob')).toBe(0);
  });

  it('maps OIDC claims to usernames', () => {
    expect(usernameFromClaim('Jane.Doe')).toBe('jane-doe');
    expect(usernameFromClaim('jane@corp.example')).toBe('jane-corp');
    expect(usernameFromClaim('___')).toBe('user');
  });

  it('redacts OAuth codes in logged URLs', () => {
    expect(redactUrl('/api/v1/auth/oidc/callback?code=abc&state=xyz&iss=x')).toBe(
      '/api/v1/auth/oidc/callback?code=[redacted]&state=[redacted]&iss=x',
    );
  });
});

describe('local login and sessions (FR-AUTH-10..13, FR-AUTH-30..33)', () => {
  it('protects the API and logs in with a secure cookie', async () => {
    const { app } = await start();
    expect((await app.inject('/api/v1/certificates')).statusCode).toBe(401);
    expect((await app.inject('/api/v1/system/status')).statusCode).toBe(200);
    expect((await app.inject('/api/v1/auth/options')).json()).toEqual({
      authEnabled: true,
      localEnabled: true,
      oidc: null,
    });
    const res = await login(app);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ username: 'alice', source: 'local', authEnabled: true });
    const cookie = res.cookies.find((c) => c.name === 'certdeck_session')!;
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
    expect(res.body).not.toContain(PW);
    const me = await app.inject({ url: '/api/v1/auth/me', cookies: cookieOf(res) });
    expect(me.json().username).toBe('alice');
    expect(
      (await app.inject({ url: '/api/v1/certificates', cookies: cookieOf(res) })).statusCode,
    ).toBe(200);
  });

  it('uses the Secure flag unless insecure cookies are enabled', async () => {
    const a = authContext({ AUTH_INSECURE_COOKIES: 'false' });
    await a.users.createLocal({ username: 'alice', password: PW });
    app = await buildApp(a.ctx);
    const res = await login(app);
    expect(res.cookies.find((c) => c.name === 'certdeck_session')?.secure).toBe(true);
  });

  it('answers wrong usernames and passwords the same way and rate-limits', async () => {
    const { app } = await start();
    const wrongPw = await login(app, 'alice', 'nope');
    const wrongUser = await login(app, 'nobody', 'nope');
    expect(wrongPw.statusCode).toBe(401);
    expect(wrongPw.json()).toEqual(wrongUser.json());
    expect(wrongPw.json().message).toBe('Invalid username or password');
    for (let i = 0; i < 9; i++) await login(app, 'alice', 'nope');
    const blocked = await login(app, 'alice', PW);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
  });

  it('expires sessions after the idle timeout and the absolute lifetime', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-28T08:00:00Z'));
    const { app } = await start({ AUTH_SESSION_TTL: '12h', AUTH_SESSION_IDLE_TIMEOUT: '2h' });
    const c = cookieOf(await login(app));
    vi.setSystemTime(new Date('2026-11-28T09:30:00Z'));
    const active = await app.inject({ url: '/api/v1/auth/me', cookies: c });
    expect(active.statusCode).toBe(200);
    const c2 = { ...c, ...cookieOf(active) };
    vi.setSystemTime(new Date('2026-11-28T11:45:00Z'));
    expect((await app.inject({ url: '/api/v1/auth/me', cookies: c2 })).statusCode).toBe(401);
  });

  it('enforces the absolute lifetime even with activity', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    let t = Date.parse('2026-11-28T00:00:00Z');
    vi.setSystemTime(t);
    const { app } = await start({ AUTH_SESSION_TTL: '3h', AUTH_SESSION_IDLE_TIMEOUT: '2h' });
    let c = cookieOf(await login(app));
    for (let i = 0; i < 3; i++) {
      t += 59 * 60_000;
      vi.setSystemTime(t);
      const r = await app.inject({ url: '/api/v1/auth/me', cookies: c });
      expect(r.statusCode).toBe(200);
      c = { ...c, ...cookieOf(r) };
    }
    t += 4 * 60_000;
    vi.setSystemTime(t);
    expect((await app.inject({ url: '/api/v1/auth/me', cookies: c })).statusCode).toBe(401);
  });

  it('logs out disabled and deleted users (FR-AUTH-32)', async () => {
    const { app, users } = await start();
    await users.createLocal({ username: 'bob', password: PW });
    const c = cookieOf(await login(app, 'bob'));
    expect((await app.inject({ url: '/api/v1/auth/me', cookies: c })).statusCode).toBe(200);
    await users.update('bob', { disabled: true });
    expect((await app.inject({ url: '/api/v1/auth/me', cookies: c })).statusCode).toBe(401);
    expect((await login(app, 'bob')).statusCode).toBe(401);
  });

  it('changes the own password with the current one (FR-AUTH-11, FR-AUTH-12)', async () => {
    const { app } = await start();
    const c = cookieOf(await login(app));
    const short = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password',
      headers: H,
      cookies: c,
      payload: { currentPassword: PW, newPassword: 'short' },
    });
    expect(short.statusCode).toBe(400);
    const wrong = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password',
      headers: H,
      cookies: c,
      payload: { currentPassword: 'nope', newPassword: 'another-long-password' },
    });
    expect(wrong.statusCode).toBe(400);
    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password',
      headers: H,
      cookies: c,
      payload: { currentPassword: PW, newPassword: 'another-long-password' },
    });
    expect(ok.statusCode).toBe(200);
    expect((await login(app, 'alice', 'another-long-password')).statusCode).toBe(200);
  });

  it('logout clears the session', async () => {
    const { app } = await start();
    const c = cookieOf(await login(app));
    const out = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: H,
      cookies: c,
    });
    expect(out.json()).toEqual({});
    const cleared = out.cookies.find((x) => x.name === 'certdeck_session');
    expect(cleared?.value).toBe('');
  });

  it('can disable the local login form (FR-AUTH-21)', async () => {
    const { app } = await start({ AUTH_LOCAL_ENABLED: 'false' });
    expect((await login(app)).statusCode).toBe(403);
  });
});

describe('bootstrap (FR-BOOT-1..3)', () => {
  it('generates the bootstrap secret and admin once', async () => {
    const a = authContext();
    await bootstrapAdmin(a.ctx.kube, a.users, a.ctx.config, log);
    const secret = a.fake.getStored(SECRETS, 'certdeck', 'certdeck-bootstrap-admin')!;
    const data = secret.data as Record<string, string>;
    expect(Buffer.from(data.username!, 'base64').toString()).toBe('admin');
    const password = Buffer.from(data.password!, 'base64').toString();
    expect(password).toHaveLength(24);
    expect(await a.users.verifyLocal('admin', password)).toBeDefined();
    app = await buildApp(a.ctx);
    const res = await login(app, 'admin', password);
    expect(res.json().bootstrapPasswordHint).toBe(true);
    // Running again does nothing once users exist.
    await bootstrapAdmin(a.ctx.kube, a.users, a.ctx.config, log);
    expect((await a.users.list()).length).toBe(1);
  });

  it('uses an existing secret and refuses a missing custom one', async () => {
    const a = authContext({ BOOTSTRAP_ADMIN_SECRET: 'my-admin' });
    await bootstrapAdmin(a.ctx.kube, a.users, a.ctx.config, log);
    expect(await a.users.list()).toEqual([]);
    a.fake.add(SECRETS, {
      apiVersion: 'v1',
      kind: 'Secret',
      metadata: { name: 'my-admin', namespace: 'certdeck' },
      data: {
        username: Buffer.from('root').toString('base64'),
        password: Buffer.from('a-very-long-password').toString('base64'),
      },
    });
    await bootstrapAdmin(a.ctx.kube, a.users, a.ctx.config, log);
    expect((await a.users.list()).map((u) => u.name)).toEqual(['root']);
  });

  it('owns the password secret by the user (FR-AUTH-1)', async () => {
    const a = authContext();
    await a.users.createLocal({ username: 'carol', password: PW });
    const s = a.fake.getStored(SECRETS, 'certdeck', 'certdeck-user-carol')!;
    expect(s.metadata.ownerReferences).toEqual([
      expect.objectContaining({
        kind: 'User',
        name: 'carol',
        uid: a.fake.getStored(USERS, 'certdeck', 'carol')!.metadata.uid,
      }),
    ]);
    expect(JSON.stringify(a.fake.getStored(USERS, 'certdeck', 'carol'))).not.toContain('argon2');
  });
});

describe('session key (FR-AUTH-30)', () => {
  it('creates the key once and shares it', async () => {
    const a = authContext();
    const k1 = await ensureSessionKey(a.ctx.kube, 'certdeck', 'certdeck-session-key');
    const k2 = await ensureSessionKey(a.ctx.kube, 'certdeck', 'certdeck-session-key');
    expect(k1).toHaveLength(32);
    expect(k2.equals(k1)).toBe(true);
  });
});

describe('user management (FR-USR-1..4)', () => {
  it('creates users with a generated password shown once', async () => {
    const { app } = await start();
    const c = cookieOf(await login(app));
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: H,
      cookies: c,
      payload: { username: 'dave', displayName: 'Dave' },
    });
    expect(res.statusCode).toBe(201);
    const pw = res.json().generatedPassword as string;
    expect(pw).toHaveLength(20);
    expect((await login(app, 'dave', pw)).statusCode).toBe(200);
    const list = (await app.inject({ url: '/api/v1/users', cookies: c })).json().items;
    expect(list.map((u: { username: string }) => u.username)).toEqual(['alice', 'dave']);
    expect(JSON.stringify(list)).not.toContain(pw);
    const bad = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: H,
      cookies: c,
      payload: { username: 'Bad Name' },
    });
    expect(bad.statusCode).toBe(400);
  });

  it('edits, resets passwords and deletes users', async () => {
    const { app, users } = await start();
    await users.createLocal({ username: 'erin', password: PW });
    const c = cookieOf(await login(app));
    const upd = await app.inject({
      method: 'PUT',
      url: '/api/v1/users/erin',
      headers: H,
      cookies: c,
      payload: { displayName: 'Erin', email: 'erin@x.test' },
    });
    expect(upd.json()).toMatchObject({ displayName: 'Erin', email: 'erin@x.test' });
    const reset = await app.inject({
      method: 'POST',
      url: '/api/v1/users/erin/password',
      headers: H,
      cookies: c,
      payload: { password: 'reset-password-123' },
    });
    expect(reset.statusCode).toBe(200);
    expect((await login(app, 'erin', 'reset-password-123')).statusCode).toBe(200);
    expect(
      (await app.inject({ method: 'DELETE', url: '/api/v1/users/erin', headers: H, cookies: c }))
        .statusCode,
    ).toBe(200);
    expect((await app.inject({ url: '/api/v1/users/erin', cookies: c })).statusCode).toBe(404);
  });

  it('prevents deleting or disabling yourself', async () => {
    const { app, users } = await start();
    await users.createLocal({ username: 'frank', password: PW });
    const c = cookieOf(await login(app));
    expect(
      (await app.inject({ method: 'DELETE', url: '/api/v1/users/alice', headers: H, cookies: c }))
        .statusCode,
    ).toBe(409);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/api/v1/users/alice',
          headers: H,
          cookies: c,
          payload: { disabled: true },
        })
      ).statusCode,
    ).toBe(409);
    // frank is not the last enabled local user while alice exists.
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/api/v1/users/frank',
          headers: H,
          cookies: c,
          payload: { disabled: true },
        })
      ).statusCode,
    ).toBe(200);
  });
});

const OIDC_SETTINGS = {
  enabled: true,
  displayName: 'Sign in with Keycloak',
  issuerURL: 'https://idp.test',
  clientID: 'certdeck',
  redirectURL: '',
  scopes: ['openid', 'profile', 'email'],
  usernameClaim: 'preferred_username',
  groupsClaim: 'groups',
  autoProvision: true,
  allowedGroups: [] as string[],
  allowedEmailDomains: [] as string[],
};

/** Runs the OIDC redirect + callback and returns the callback response. */
async function oidcLogin(
  a: App,
  oidcClient: { lastFlow?: { state: string } },
  opts: { state?: string } = {},
) {
  const start = await a.inject({ url: '/api/v1/auth/oidc/login?redirect=/certificates' });
  expect(start.statusCode).toBe(302);
  const state = opts.state ?? oidcClient.lastFlow!.state;
  return a.inject({
    url: `/api/v1/auth/oidc/callback?code=abc&state=${state}`,
    cookies: cookieOf(start),
  });
}

describe('OIDC (FR-AUTH-20..24, FR-AUTH-34)', () => {
  it('logs in, auto-provisions once and redirects back', async () => {
    const { app, oidc, oidcClient, users } = await start();
    await oidc.save(OIDC_SETTINGS);
    expect((await app.inject('/api/v1/auth/options')).json().oidc).toEqual({
      displayName: 'Sign in with Keycloak',
    });
    const startRes = await app.inject({
      url: '/api/v1/auth/oidc/login?redirect=/certificates',
      headers: { host: 'certs.example.com' },
    });
    expect(startRes.headers.location).toContain(
      'redirect_uri=http%3A%2F%2Fcerts.example.com%2Fapi%2Fv1%2Fauth%2Foidc%2Fcallback',
    );
    const cb = await oidcLogin(app, oidcClient);
    expect(cb.statusCode).toBe(302);
    expect(cb.headers.location).toBe('/certificates');
    const me = await app.inject({ url: '/api/v1/auth/me', cookies: cookieOf(cb) });
    expect(me.json()).toMatchObject({ username: 'jane', source: 'oidc', email: 'jane@corp.test' });
    await oidcLogin(app, oidcClient);
    expect((await users.list()).filter((u) => u.source === 'oidc')).toHaveLength(1);
    const out = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: H,
      cookies: cookieOf(cb),
    });
    expect(out.json().endSessionUrl).toContain(
      'https://idp.test/logout?id_token_hint=id.token.test',
    );
  });

  it('rejects wrong state, disallowed groups and domains, unknown users without auto-provisioning', async () => {
    const { app, oidc, oidcClient } = await start();
    await oidc.save(OIDC_SETTINGS);
    expect((await oidcLogin(app, oidcClient, { state: 'forged' })).headers.location).toBe(
      '/login?error=oidc_failed',
    );
    await oidc.save({ ...OIDC_SETTINGS, allowedGroups: ['admins'] });
    expect((await oidcLogin(app, oidcClient)).headers.location).toBe('/login?error=oidc_no_access');
    await oidc.save({ ...OIDC_SETTINGS, allowedEmailDomains: ['other.test'] });
    expect((await oidcLogin(app, oidcClient)).headers.location).toBe('/login?error=oidc_no_access');
    await oidc.save({
      ...OIDC_SETTINGS,
      allowedGroups: ['devs'],
      allowedEmailDomains: ['corp.test'],
      autoProvision: false,
    });
    expect((await oidcLogin(app, oidcClient)).headers.location).toBe(
      '/login?error=oidc_unknown_user',
    );
    expect(
      (await app.inject('/api/v1/auth/oidc/callback?error=access_denied')).headers.location,
    ).toBe('/login?error=oidc_cancelled');
  });

  it('protects the last enabled local user unless OIDC works (FR-USR-4)', async () => {
    const { app, oidc, oidcClient } = await start();
    await oidc.save(OIDC_SETTINGS);
    const jane = cookieOf(await oidcLogin(app, oidcClient));
    oidcClient.failDiscovery = true;
    await oidc.save(OIDC_SETTINGS); // clears the discovery cache
    const del = () =>
      app.inject({ method: 'DELETE', url: '/api/v1/users/alice', headers: H, cookies: jane });
    const blocked = await del();
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().message).toMatch(/last enabled local user/);
    oidcClient.failDiscovery = false;
    await oidc.save(OIDC_SETTINGS);
    expect((await del()).statusCode).toBe(200);
  });

  it('settings keep the client secret write-only and test discovery', async () => {
    const { app, fake } = await start();
    const c = cookieOf(await login(app));
    const put = await app.inject({
      method: 'PUT',
      url: '/api/v1/settings/oidc',
      headers: H,
      cookies: c,
      payload: { ...OIDC_SETTINGS, clientSecret: 'top-secret' },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json().hasClientSecret).toBe(true);
    expect(put.body).not.toContain('top-secret');
    const stored = fake.getStored(SECRETS, 'certdeck', 'certdeck-oidc')!.data as Record<
      string,
      string
    >;
    expect(Buffer.from(stored.clientSecret!, 'base64').toString()).toBe('top-secret');
    const get = await app.inject({ url: '/api/v1/settings/oidc', cookies: c });
    expect(get.json()).toMatchObject({
      enabled: true,
      issuerURL: 'https://idp.test',
      hasClientSecret: true,
    });
    const invalid = await app.inject({
      method: 'PUT',
      url: '/api/v1/settings/oidc',
      headers: H,
      cookies: c,
      payload: { ...OIDC_SETTINGS, issuerURL: '' },
    });
    expect(invalid.statusCode).toBe(400);
    const test = await app.inject({
      method: 'POST',
      url: '/api/v1/settings/oidc/test',
      headers: H,
      cookies: c,
      payload: { issuerURL: 'https://idp.test' },
    });
    expect(test.json()).toMatchObject({
      ok: true,
      issuer: 'https://idp.test',
      endSessionEndpoint: 'https://idp.test/logout',
    });
  });

  it('applies the Helm preset only once (ADR-0003)', async () => {
    const a = authContext();
    const preset = {
      issuerURL: 'https://idp.test',
      clientID: 'certdeck',
      clientSecretName: 'oidc-secret',
    };
    expect(await a.oidc.applyPreset(preset)).toBe(true);
    expect(await a.oidc.applyPreset({ ...preset, clientID: 'changed' })).toBe(false);
    expect((await a.oidc.settings()).clientID).toBe('certdeck');
  });
});

describe('local mode (ADR-0002)', () => {
  it('has no login and rejects user management with AUTH_DISABLED', async () => {
    app = await buildApp(testContext({ config: testConfig() }, new FakeKubeTransport()));
    expect((await app.inject('/api/v1/auth/me')).json()).toMatchObject({
      username: 'local',
      source: 'none',
      authEnabled: false,
    });
    expect((await app.inject('/api/v1/auth/options')).json()).toEqual({
      authEnabled: false,
      localEnabled: false,
      oidc: null,
    });
    const users = await app.inject('/api/v1/users');
    expect(users.statusCode).toBe(409);
    expect(users.json().code).toBe('AUTH_DISABLED');
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          headers: H,
          payload: { username: 'a', password: 'b' },
        })
      ).statusCode,
    ).toBe(409);
  });
});
