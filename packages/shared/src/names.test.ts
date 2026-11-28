import { describe, expect, it } from 'vitest';
import { isDns1123Label, isDns1123Subdomain, K8sNameSchema, NamespaceSchema } from './names.js';

describe('DNS-1123 validation (NFR-SEC-3)', () => {
  it.each(['a', 'my-cert', 'a.b-c.d', '0abc', 'x'.repeat(253)])('accepts subdomain %s', (v) => {
    expect(isDns1123Subdomain(v)).toBe(true);
  });
  it.each(['', 'A', '-a', 'a-', 'a_b', 'a..b', '.a', 'x'.repeat(254), 'ä'])(
    'rejects subdomain %j',
    (v) => {
      expect(isDns1123Subdomain(v)).toBe(false);
    },
  );
  it('labels reject dots and more than 63 characters', () => {
    expect(isDns1123Label('cert-manager')).toBe(true);
    expect(isDns1123Label('a.b')).toBe(false);
    expect(isDns1123Label('x'.repeat(64))).toBe(false);
  });
  it('schemas report a readable message', () => {
    const r = K8sNameSchema.safeParse('Bad_Name');
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toMatch(/DNS-1123/);
    expect(NamespaceSchema.safeParse('default').success).toBe(true);
  });
});
