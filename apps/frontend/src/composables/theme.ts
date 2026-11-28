import { useTheme } from 'vuetify';

// FR-UI-2 (ADR-0006): dark by default, as in capi-navigator; the user's choice is a per-browser
// convenience in localStorage.
export type ThemeName = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'certdeck-theme';
export const DEFAULT_THEME: ThemeName = 'dark';

/** The stored theme, or dark if nothing (valid) is stored. */
export function storedTheme(): ThemeName {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch {
    // Storage unavailable (private mode).
  }
  return DEFAULT_THEME;
}

export function useThemeSwitch() {
  const theme = useTheme();

  function setTheme(name: ThemeName): void {
    void theme.change(name);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, name);
    } catch {
      // Storage unavailable: the choice lasts for this page only.
    }
  }

  function toggle(): void {
    setTheme(theme.global.current.value.dark ? 'light' : 'dark');
  }

  return { theme, setTheme, toggle };
}
