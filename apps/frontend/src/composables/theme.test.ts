import { afterEach, describe, expect, it } from 'vitest';
import { THEME_STORAGE_KEY, storedTheme } from './theme.js';

afterEach(() => localStorage.clear());

describe('theme (FR-UI-2, ADR-0006)', () => {
  it('starts dark when nothing is stored', () => {
    expect(storedTheme()).toBe('dark');
  });
  it('keeps an explicit choice', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    expect(storedTheme()).toBe('light');
  });
  it('ignores invalid values', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'purple');
    expect(storedTheme()).toBe('dark');
  });
});
