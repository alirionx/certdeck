import { useTheme } from 'vuetify';

// FR-UI-2: light/dark theme, following the system preference until the user picks one; the
// choice is a per-browser convenience in localStorage.
export type ThemeName = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'certdeck-theme';

function systemTheme(): ThemeName {
  try {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/** The stored theme, or the system preference if nothing (valid) is stored. */
export function storedTheme(): ThemeName {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch {
    // Storage unavailable (private mode).
  }
  return systemTheme();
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
