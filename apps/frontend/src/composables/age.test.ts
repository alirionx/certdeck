import { describe, expect, it } from 'vitest';
import { daysUntil, expiryColor, formatAge } from './age.js';

const NOW = Date.parse('2026-11-28T12:00:00Z');

describe('formatAge', () => {
  it.each([
    ['2026-11-28T11:59:15Z', '45s'],
    ['2026-11-28T11:48:00Z', '12m'],
    ['2026-11-28T09:30:00Z', '2h30m'],
    ['2026-11-27T12:00:00Z', '1d'],
    ['2026-11-01T12:00:00Z', '27d'],
  ])('%s → %s', (iso, age) => expect(formatAge(iso, NOW)).toBe(age));
  it('shows a dash without a date', () => expect(formatAge(undefined, NOW)).toBe('–'));
});

describe('expiry chips (FR-UI-5)', () => {
  it('colours by remaining days', () => {
    expect(expiryColor(daysUntil('2026-12-01T12:00:00Z', NOW))).toBe('error');
    expect(expiryColor(daysUntil('2026-12-20T12:00:00Z', NOW))).toBe('warning');
    expect(expiryColor(daysUntil('2027-06-01T12:00:00Z', NOW))).toBe('success');
    expect(expiryColor(daysUntil('2026-11-01T12:00:00Z', NOW))).toBe('error');
    expect(expiryColor(undefined)).toBeUndefined();
  });
});
