import { describe, expect, it } from 'vitest';
import { detectMode, loadConfig } from './env.js';
import { parseDuration } from './duration.js';

describe('parseDuration', () => {
  it.each([
    ['12h', 43_200_000],
    ['90m', 5_400_000],
    ['1h30m', 5_400_000],
    ['30s', 30_000],
    ['250ms', 250],
  ])('%s', (v, ms) => expect(parseDuration(v)).toBe(ms));
  it.each(['', '12', 'h', '1x', '1h 30m'])('rejects %j', (v) => {
    expect(() => parseDuration(v)).toThrow(/Invalid duration/);
  });
});

describe('mode detection (FR-MODE-1)', () => {
  it('is in-cluster only with the service host and the token file', () => {
    expect(detectMode({ KUBERNETES_SERVICE_HOST: '10.0.0.1' }, () => true)).toBe('in-cluster');
    expect(detectMode({ KUBERNETES_SERVICE_HOST: '10.0.0.1' }, () => false)).toBe('local');
    expect(detectMode({}, () => true)).toBe('local');
  });

  it('AUTH_MODE=auto follows the mode', () => {
    expect(loadConfig({}, 'in-cluster').authEnabled).toBe(true);
    expect(loadConfig({}, 'local').authEnabled).toBe(false);
  });

  it('AUTH_MODE overrides the mode and warns when disabled in-cluster', () => {
    expect(loadConfig({ AUTH_MODE: 'enabled' }, 'local').authEnabled).toBe(true);
    const c = loadConfig({ AUTH_MODE: 'disabled' }, 'in-cluster');
    expect(c.authEnabled).toBe(false);
    expect(c.warnings[0]).toMatch(/AUTH_MODE=disabled/);
  });
});

describe('loadConfig', () => {
  it('has the documented defaults', () => {
    const c = loadConfig({}, 'local');
    expect(c.port).toBe(8080);
    expect(c.clusterResourceNamespace).toBe('cert-manager');
    expect(c.releaseNamespace).toBe('certdeck');
    expect(c.sessionKeySecret).toBe('certdeck-session-key');
    expect(c.bootstrapAdminSecret).toBe('certdeck-bootstrap-admin');
    expect(c.auth.sessionTtlMs).toBe(12 * 3_600_000);
    expect(c.auth.idleTimeoutMs).toBe(2 * 3_600_000);
    expect(c.watchNamespaces).toEqual([]);
    expect(c.expiryWarningDays).toBe(30);
  });

  it('adds the cluster resource namespace to a namespace restriction (FR-RBAC-1)', () => {
    const c = loadConfig({ WATCH_NAMESPACES: 'team-a, team-b,' }, 'local');
    expect(c.watchNamespaces).toEqual(['team-a', 'team-b', 'cert-manager']);
  });

  it('fails fast with all problems listed', () => {
    expect(() => loadConfig({ PORT: 'x', AUTH_SESSION_TTL: 'forever' }, 'local')).toThrow(
      /PORT[\s\S]*AUTH_SESSION_TTL/,
    );
  });
});
