import {
  DEFAULT_THEME,
  DEFAULT_UI_MODE,
  isThemeMode,
  isUiMode,
  type ThemeMode,
  type UiMode,
} from '@gamebox/core/constants';

export interface PreferenceValues {
  theme: ThemeMode;
  uiMode: UiMode;
  parentalFilter: boolean;
}

/** `public/theme-init.js` repeats this key and these colors because it runs before the bundle. */
export const PREFERENCES_KEY = 'gamebox:preferences';
export const THEME_COLORS: Record<ThemeMode, string> = {
  light: '#e6eeff',
  dark: '#171a3d',
  oled: '#000000',
};

export function parsePreferences(raw: string | null): PreferenceValues {
  let saved: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw ?? '{}');
    if (typeof parsed === 'object' && parsed !== null) saved = { ...parsed };
  } catch {
    // Corrupt value: fall through to the defaults.
  }
  return {
    theme: isThemeMode(saved['theme']) ? saved['theme'] : DEFAULT_THEME,
    uiMode: isUiMode(saved['uiMode']) ? saved['uiMode'] : DEFAULT_UI_MODE,
    parentalFilter: saved['parentalFilter'] === true,
  };
}
