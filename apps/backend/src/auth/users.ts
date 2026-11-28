import {
  BOOTSTRAP_USER_ANNOTATION,
  ErrorCode,
  LABELS,
  MANAGED_BY_VALUE,
  type KubeObject,
  type UserSummary,
} from '@certdeck/shared';
import { AppError } from '../http/app-error.js';
import type { Kube } from '../k8s/kube.js';
import { DUMMY_HASH, hashPassword, verifyPassword } from './passwords.js';

export interface UserRecord {
  name: string;
  displayName?: string;
  email?: string;
  source: 'local' | 'oidc';
  disabled: boolean;
  passwordSecretRef?: { name: string; key: string };
  oidc?: { subject: string; issuer: string };
  lastLoginAt?: string;
  passwordChangedAt?: string;
  bootstrap: boolean;
  uid?: string;
  creationTimestamp?: string;
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};

export function toRecord(o: KubeObject): UserRecord {
  const spec = obj(o.spec);
  const status = obj(o.status);
  const ref = obj(spec.passwordSecretRef);
  const oidc = obj(spec.oidc);
  return {
    name: o.metadata.name,
    ...(str(spec.displayName) ? { displayName: str(spec.displayName) } : {}),
    ...(str(spec.email) ? { email: str(spec.email) } : {}),
    source: spec.source === 'oidc' ? 'oidc' : 'local',
    disabled: spec.disabled === true,
    ...(str(ref.name)
      ? { passwordSecretRef: { name: str(ref.name)!, key: str(ref.key) ?? 'passwordHash' } }
      : {}),
    ...(str(oidc.subject)
      ? { oidc: { subject: str(oidc.subject)!, issuer: str(oidc.issuer) ?? '' } }
      : {}),
    ...(str(status.lastLoginAt) ? { lastLoginAt: str(status.lastLoginAt) } : {}),
    ...(str(status.passwordChangedAt) ? { passwordChangedAt: str(status.passwordChangedAt) } : {}),
    bootstrap: o.metadata.annotations?.[BOOTSTRAP_USER_ANNOTATION] === 'true',
    ...(o.metadata.uid ? { uid: o.metadata.uid } : {}),
    ...(o.metadata.creationTimestamp ? { creationTimestamp: o.metadata.creationTimestamp } : {}),
  };
}

export function toSummary(u: UserRecord): UserSummary {
  return {
    username: u.name,
    ...(u.displayName ? { displayName: u.displayName } : {}),
    ...(u.email ? { email: u.email } : {}),
    source: u.source,
    disabled: u.disabled,
    ...(u.lastLoginAt ? { lastLoginAt: u.lastLoginAt } : {}),
    ...(u.passwordChangedAt ? { passwordChangedAt: u.passwordChangedAt } : {}),
    ...(u.oidc ? { oidcIssuer: u.oidc.issuer } : {}),
    bootstrap: u.bootstrap,
    ...(u.creationTimestamp ? { creationTimestamp: u.creationTimestamp } : {}),
  };
}

/**
 * User CRs and their password-hash Secrets in the release namespace (§7.1). Lookups for
 * authenticated requests go through a short-lived cache (FR-AUTH-32: ≤ 30 s).
 */
export class UserStore {
  private cache = new Map<string, { at: number; user: UserRecord | undefined }>();

  constructor(
    private readonly kube: Kube,
    readonly namespace: string,
    private readonly cacheMs = 30_000,
    private readonly now: () => number = Date.now,
  ) {}

  async list(): Promise<UserRecord[]> {
    return (await this.kube.listIn('users', this.namespace))
      .map(toRecord)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async get(name: string): Promise<UserRecord | undefined> {
    const o = await this.kube.getOptional('users', this.namespace, name);
    const user = o ? toRecord(o) : undefined;
    this.cache.set(name, { at: this.now(), user });
    return user;
  }

  /** For the session check on every request. */
  async cached(name: string): Promise<UserRecord | undefined> {
    const c = this.cache.get(name);
    if (c && this.now() - c.at < this.cacheMs) return c.user;
    return this.get(name);
  }

  invalidate(name: string): void {
    this.cache.delete(name);
  }

  private secretName(username: string): string {
    return `certdeck-user-${username}`;
  }

  /** Creates a local user and its hash Secret, owned by the User so it is garbage-collected (FR-AUTH-1). */
  async createLocal(
    input: { username: string; displayName?: string; email?: string; password: string },
    opts: { bootstrap?: boolean } = {},
  ): Promise<UserRecord> {
    const secretName = this.secretName(input.username);
    const created = await this.kube.create('users', {
      apiVersion: 'certdeck.io/v1alpha1',
      kind: 'User',
      metadata: {
        name: input.username,
        namespace: this.namespace,
        labels: { [LABELS.managedBy]: MANAGED_BY_VALUE },
        ...(opts.bootstrap ? { annotations: { [BOOTSTRAP_USER_ANNOTATION]: 'true' } } : {}),
      },
      spec: {
        source: 'local',
        disabled: false,
        ...(input.displayName ? { displayName: input.displayName } : {}),
        ...(input.email ? { email: input.email } : {}),
        passwordSecretRef: { name: secretName, key: 'passwordHash' },
      },
    });
    try {
      await this.writeHash(created, await hashPassword(input.password));
    } catch (err) {
      // No half-created users: without a hash the user could never log in.
      await this.kube.delete('users', this.namespace, input.username).catch(() => undefined);
      throw err;
    }
    this.invalidate(input.username);
    return toRecord(created);
  }

  private async writeHash(user: KubeObject, hashed: string): Promise<void> {
    const name = this.secretName(user.metadata.name);
    const secret = {
      metadata: {
        name,
        namespace: this.namespace,
        labels: { [LABELS.managedBy]: MANAGED_BY_VALUE },
        ownerReferences: [
          {
            apiVersion: 'certdeck.io/v1alpha1',
            kind: 'User',
            name: user.metadata.name,
            uid: user.metadata.uid!,
          },
        ],
      },
      type: 'Opaque',
      data: { passwordHash: Buffer.from(hashed).toString('base64') },
    };
    const existing = await this.kube.getSecret(this.namespace, name);
    if (existing) {
      await this.kube.replaceSecret({
        ...secret,
        metadata: { ...secret.metadata, resourceVersion: existing.metadata.resourceVersion },
      });
    } else {
      await this.kube.createSecret(secret);
    }
  }

  async setPassword(username: string, password: string): Promise<void> {
    const user = await this.kube.get('users', this.namespace, username);
    if (toRecord(user).source !== 'local') {
      throw new AppError(
        400,
        ErrorCode.ValidationFailed,
        'OIDC users have no password in certdeck',
      );
    }
    await this.writeHash(user, await hashPassword(password));
    if (!toRecord(user).passwordSecretRef) {
      await this.kube.patch('users', this.namespace, username, {
        spec: { passwordSecretRef: { name: this.secretName(username), key: 'passwordHash' } },
      });
    }
    await this.kube
      .patchStatus('users', this.namespace, username, {
        status: { passwordChangedAt: new Date(this.now()).toISOString() },
      })
      .catch(() => undefined);
    this.invalidate(username);
  }

  /** Verifies a local login; always spends the hashing time, even for unknown users (FR-AUTH-13). */
  async verifyLocal(username: string, password: string): Promise<UserRecord | undefined> {
    const user = /^[a-z0-9-]{1,63}$/.test(username) ? await this.get(username) : undefined;
    let hashed = await DUMMY_HASH;
    let usable = false;
    if (user && user.source === 'local' && user.passwordSecretRef) {
      const secret = await this.kube.getSecret(this.namespace, user.passwordSecretRef.name);
      const v = secret?.data?.[user.passwordSecretRef.key];
      if (v) {
        hashed = Buffer.from(v, 'base64').toString('utf8');
        usable = true;
      }
    }
    const ok = await verifyPassword(hashed, password);
    return ok && usable && user && !user.disabled ? user : undefined;
  }

  async update(
    name: string,
    patch: { displayName?: string; email?: string; disabled?: boolean },
  ): Promise<UserRecord> {
    const spec: Record<string, unknown> = {};
    if (patch.displayName !== undefined) spec.displayName = patch.displayName || null;
    if (patch.email !== undefined) spec.email = patch.email || null;
    if (patch.disabled !== undefined) spec.disabled = patch.disabled;
    const o = await this.kube.patch('users', this.namespace, name, { spec });
    this.invalidate(name);
    return toRecord(o);
  }

  async delete(name: string): Promise<void> {
    await this.kube.delete('users', this.namespace, name);
    this.invalidate(name);
  }

  async findOidc(issuer: string, subject: string): Promise<UserRecord | undefined> {
    return (await this.list()).find(
      (u) => u.source === 'oidc' && u.oidc?.issuer === issuer && u.oidc.subject === subject,
    );
  }

  async createOidc(input: {
    username: string;
    displayName?: string;
    email?: string;
    issuer: string;
    subject: string;
  }) {
    const created = await this.kube.create('users', {
      apiVersion: 'certdeck.io/v1alpha1',
      kind: 'User',
      metadata: {
        name: input.username,
        namespace: this.namespace,
        labels: { [LABELS.managedBy]: MANAGED_BY_VALUE },
      },
      spec: {
        source: 'oidc',
        disabled: false,
        ...(input.displayName ? { displayName: input.displayName } : {}),
        ...(input.email ? { email: input.email } : {}),
        oidc: { subject: input.subject, issuer: input.issuer },
      },
    });
    return toRecord(created);
  }

  /** Best effort: a failed status write must not fail the login. */
  async recordLogin(name: string): Promise<void> {
    await this.kube
      .patchStatus('users', this.namespace, name, {
        status: { lastLoginAt: new Date(this.now()).toISOString() },
      })
      .catch(() => undefined);
  }
}
