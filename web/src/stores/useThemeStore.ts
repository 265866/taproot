import { create } from 'zustand';
import type { ThemeOptions } from 'pergola';
import { STORAGE_KEY_THEME } from '@/utils/constants';

interface ThemeState {
  /** What is on screen: the choice, or the system's side of "auto". */
  resolvedTheme: 'light' | 'dark';
}

// index.html's script has set the mode by the time this loads.
const firstMode = (): ThemeState['resolvedTheme'] =>
  typeof document !== 'undefined' && document.documentElement.dataset.pgMode === 'light'
    ? 'light'
    : 'dark';

/**
 * The theme for pages that pick an icon or an editor theme by it. Pergola keeps the choice, applies
 * it, and follows the system and other tabs; a page that uses Pergola reads its `useTheme()`.
 */
export const useThemeStore = create<ThemeState>(() => ({ resolvedTheme: firstMode() }));

/**
 * For Pergola's provider. The key is the one the theme was always kept under, and Pergola also
 * reads what older versions stored there. index.html's script has the same key and default.
 */
export const THEME_OPTIONS: ThemeOptions = {
  storageKey: STORAGE_KEY_THEME,
  defaultChoice: 'dark',
  onChange: ({ mode }) => useThemeStore.setState({ resolvedTheme: mode }),
};
