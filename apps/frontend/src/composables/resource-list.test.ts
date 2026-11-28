import { describe, expect, it } from 'vitest';
import { rowFilter } from './resource-list.js';

describe('list search (FR-GEN-1)', () => {
  const raw = {
    name: 'web',
    namespace: 'team-a',
    dnsNames: ['shop.example'],
    issuerRef: { name: 'corp-ca' },
  };
  it.each(['WEB', 'team', 'shop.ex', 'corp'])('matches %s in any field', (q) => {
    expect(rowFilter(undefined, q, { raw })).toBe(true);
  });
  it('does not match unrelated text', () => {
    expect(rowFilter(undefined, 'nope', { raw })).toBe(false);
    expect(rowFilter(undefined, 'x')).toBe(false);
  });
});
