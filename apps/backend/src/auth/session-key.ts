import { randomBytes } from 'node:crypto';
import { LABELS, MANAGED_BY_VALUE } from '@certdeck/shared';
import { isConflict } from '../k8s/errors.js';
import type { Kube } from '../k8s/kube.js';

/**
 * FR-AUTH-30: the session encryption key lives in a Secret so all replicas share it. The first
 * replica creates it; a replica that loses the create race (409) reads the winner's key.
 */
export async function ensureSessionKey(
  kube: Kube,
  namespace: string,
  name: string,
): Promise<Buffer> {
  const read = async () => {
    const s = await kube.getSecret(namespace, name);
    const v = s?.data?.key;
    if (!v) return undefined;
    const key = Buffer.from(v, 'base64');
    if (key.length !== 32)
      throw new Error(`Secret ${namespace}/${name} must contain a 32-byte "key"`);
    return key;
  };
  const existing = await read();
  if (existing) return existing;
  const key = randomBytes(32);
  try {
    await kube.createSecret({
      metadata: { name, namespace, labels: { [LABELS.managedBy]: MANAGED_BY_VALUE } },
      type: 'Opaque',
      data: { key: key.toString('base64') },
    });
    return key;
  } catch (err) {
    if (!isConflict(err)) throw err;
    const winner = await read();
    if (!winner) throw err;
    return winner;
  }
}
