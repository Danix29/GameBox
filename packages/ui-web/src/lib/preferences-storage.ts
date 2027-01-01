import {
  DEFAULT_THEME,
  DEFAULT_UI_MODE,
  isThemeMode,
  isUiMode,
  type ThemeMode,
  type UiMode,
} from '@gamebox/core/constants';
import { DEFAULT_SKIN, isSkin, type Skin } from './skins.ts';

export interface PreferenceValues {
  /** The one kept in the account. */
  theme: ThemeMode;
  /** Only of this device: the account may be open on a phone at night and on a computer by day. */
  followsSystem: boolean;
  /** Only of this device too. */
  skin: Skin;
  uiMode: UiMode;
  parentalFilter: boolean;
}

/** What the person chooses, and what ends up on the screen. */
export type ThemeChoice = 'light' | 'dark' | 'auto';
export type ShownTheme = 'light' | 'oled';

/** `public/theme-init.js` repeats this key and these rules: it runs before the bundle. */
export const PREFERENCES_KEY = 'gamebox:preferences';
export const DARK_QUERY = '(prefers-color-scheme: dark)';

type ThemeValues = Pick<PreferenceValues, 'theme' | 'followsSystem'>;

/** Every dark theme is pure black: old accounts may still say `dark`. */
export function shownTheme({ theme, followsSystem }: ThemeValues, isSystemDark: boolean): ShownTheme {
  const isDark = followsSystem ? isSystemDark : theme !== 'light';
  return isDark ? 'oled' : 'light';
}

export function themeChoice({ theme, followsSystem }: ThemeValues): ThemeChoice {
  if (followsSystem) return 'auto';
  return theme === 'light' ? 'light' : 'dark';
}

export function choicePatch(choice: ThemeChoice): Partial<ThemeValues> {
  if (choice === 'auto') return { followsSystem: true };
  return { theme: choice === 'light' ? 'light' : 'oled', followsSystem: false };
}

export function parsePreferences(raw: string | null): PreferenceValues {
  let saved: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw ?? '{}');
    if (typeof parsed === 'object' && parsed !== null) saved = { ...parsed };
  } catch {
    // Corrupt value: fall through to the defaults.
  }
  const theme = saved['theme'];
  return {
    theme: isThemeMode(theme) ? theme : DEFAULT_THEME,
    followsSystem: saved['followsSystem'] === true || !isThemeMode(theme),
    skin: isSkin(saved['skin']) ? saved['skin'] : DEFAULT_SKIN,
    uiMode: isUiMode(saved['uiMode']) ? saved['uiMode'] : DEFAULT_UI_MODE,
    parentalFilter: saved['parentalFilter'] === true,
  };
}
