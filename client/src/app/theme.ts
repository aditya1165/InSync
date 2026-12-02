// Light / Dark theme (UI re-skin UI-R1): Light by default, remembered per browser, applied as
// `data-theme` on <html> so tokens.css can switch every colour at once.
import { useCallback, useState } from 'react';

export type Theme = 'light' | 'dark';
const KEY = 'caac-theme';

export function storedTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

/** The current theme and a setter that applies and remembers it. */
export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setState] = useState<Theme>(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : storedTheme()));
  const set = useCallback((next: Theme) => {
    applyTheme(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Storage may be unavailable; the theme still applies for this page.
    }
    setState(next);
  }, []);
  return [theme, set];
}
