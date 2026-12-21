/** Plain values and types with no Zod import, safe for the initial app bundle. */
export const VISIBILITIES = ['friends', 'group', 'private'] as const;
export const THEME_MODES = ['light', 'dark', 'oled'] as const;
export const UI_MODES = ['simple', 'advanced'] as const;
export const FRIENDSHIP_STATUSES = ['pending', 'accepted', 'blocked'] as const;
export const GROUP_ROLES = ['owner', 'admin', 'member'] as const;

export type Visibility = (typeof VISIBILITIES)[number];
export type ThemeMode = (typeof THEME_MODES)[number];
export type UiMode = (typeof UI_MODES)[number];
export type FriendshipStatus = (typeof FRIENDSHIP_STATUSES)[number];
export type GroupRole = (typeof GROUP_ROLES)[number];

export const DEFAULT_THEME: ThemeMode = 'light';
export const DEFAULT_UI_MODE: UiMode = 'simple';

export const BIRTH_YEAR_MIN = 1920;
export const BIRTH_YEAR_MAX = 2025;
export const DISPLAY_NAME_MAX = 40;
export const GROUP_NAME_MIN = 2;
export const GROUP_NAME_MAX = 60;

const includes = <T extends string>(options: readonly T[], value: unknown): value is T =>
  options.some((option) => option === value);

export const isThemeMode = (value: unknown): value is ThemeMode => includes(THEME_MODES, value);
export const isUiMode = (value: unknown): value is UiMode => includes(UI_MODES, value);
