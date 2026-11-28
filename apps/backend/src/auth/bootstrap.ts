import type { FastifyBaseLogger } from 'fastify';
import { LABELS, MANAGED_BY_VALUE, UsernameSchema } from '@certdeck/shared';
import type { Config } from '../config/env.js';
import { isConflict } from '../k8s/errors.js';
import type { Kube } from '../k8s/kube.js';
import { generatePassword } from './passwords.js';
import type { UserStore } from './users.js';

/**
 * FR-BOOT-1/2: if no User exists, create a local admin from the bootstrap Secret. Without an
 * existing Secret the app generates `admin` + a random 24-character password and stores it in
 * `<release>-bootstrap-admin` (NOTES.txt shows how to read it). The password is never logged.
 */
export async function bootstrapAdmin(
  kube: Kube,
  users: UserStore,
  config: Config,
  log: FastifyBaseLogger,
): Promise<void> {
  if ((await users.list()).length > 0) return;
  const ns = config.releaseNamespace;
  const name = config.bootstrapAdminSecret;
  const generatedName = `${config.releaseName}-bootstrap-admin`;
  let secret = await kube.getSecret(ns, name);
  if (!secret) {
    if (name !== generatedName) {
      log.error(
        { secret: `${ns}/${name}` },
        'bootstrap admin secret not found; no user can log in',
      );
      return;
    }
    try {
      await kube.createSecret({
        metadata: { name, namespace: ns, labels: { [LABELS.managedBy]: MANAGED_BY_VALUE } },
        type: 'Opaque',
        data: {
          username: Buffer.from('admin').toString('base64'),
          password: Buffer.from(generatePassword(24)).toString('base64'),
        },
      });
    } catch (err) {
      if (!isConflict(err)) throw err;
    }
    secret = await kube.getSecret(ns, name);
  }
  const username = Buffer.from(secret?.data?.username ?? '', 'base64')
    .toString('utf8')
    .trim();
  const password = Buffer.from(secret?.data?.password ?? '', 'base64').toString('utf8');
  if (!UsernameSchema.safeParse(username).success || password.length < 12) {
    log.error(
      { secret: `${ns}/${name}` },
      'bootstrap admin secret needs a DNS-1123 "username" and a "password" of at least 12 characters',
    );
    return;
  }
  try {
    await users.createLocal(
      { username, displayName: 'Administrator', password },
      { bootstrap: true },
    );
    log.info({ username, secret: `${ns}/${name}` }, 'created bootstrap admin user');
  } catch (err) {
    // Another replica created it at the same time.
    if (!isConflict(err)) throw err;
  }
}
