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

export const GAME_KINDS = ['board', 'video', 'utility', 'party'] as const;
export const PLATFORM_FAMILIES = ['pc', 'console', 'mobile', 'emulator', 'physical', 'other'] as const;
export const PLATFORM_IDS = [
  'physical_board',
  'steam',
  'epic',
  'hydra',
  'xbox',
  'nintendo_switch',
  'ps5',
  'ps4',
  'ps3',
  'android',
  'ios',
  'emulator_switch',
  'emulator_ps3',
  'emulator_retro',
  'builtin_party',
  'other',
] as const;
export const LIBRARY_STATUSES = [
  'installed',
  'owned_digital',
  'owned_physical',
  'backlog',
  'playing',
  'completed',
  'lent_out',
  'wishlist',
  'sold_lost',
  'subscription',
  'family_shared',
  'unofficial_local',
] as const;
export const SUBSCRIPTION_SOURCES = [
  'gamepass',
  'psplus',
  'switch_online',
  'ea_play',
  'steam_family',
] as const;
export const MULTIPLAYER_MODES = [
  'single',
  'local_couch',
  'online_each_copy',
  'online_remote_play',
  'physical_one_copy',
] as const;
export const MOTIVATIONS = [
  'risas_caos',
  'estrategia_cerebro',
  'cooperativo_equipo',
  'historia_inmersion',
  'cozy_relax',
  'tension_competitiva',
  'reflejos_accion',
  'deduccion_faroleo',
  'creatividad_dibujo',
  'rapido_filler',
] as const;
export const MOTIVATION_LABELS: Record<Motivation, string> = {
  risas_caos: 'Risas y caos',
  estrategia_cerebro: 'Estrategia',
  cooperativo_equipo: 'Cooperativo',
  historia_inmersion: 'Historia',
  cozy_relax: 'Tranquilo',
  tension_competitiva: 'Competitivo',
  reflejos_accion: 'Reflejos',
  deduccion_faroleo: 'Deducción y faroleo',
  creatividad_dibujo: 'Creatividad',
  rapido_filler: 'Rápido',
};
export const TABLE_SPACES = ['none', 'small', 'medium', 'large'] as const;
export const NOISE_LEVELS = ['quiet', 'talkative', 'loud'] as const;
export const TEXT_DEPENDENCIES = ['none', 'low', 'medium', 'high'] as const;
export const PEGI_RATINGS = [3, 7, 12, 16, 18] as const;
export const EXTERNAL_ID_KEYS = ['bgg_id', 'igdb_id', 'steam_appid', 'android_pkg'] as const;
/** The party games that come with the app. */
export const BUILTIN_SLUGS = [
  'impostor',
  'tabu',
  'pictionary',
  'mimica',
  'quien_soy',
  'espia',
  'hombres_lobo',
  'codenames',
] as const;

export type GameKind = (typeof GAME_KINDS)[number];
export type PlatformId = (typeof PLATFORM_IDS)[number];
export type LibraryStatus = (typeof LIBRARY_STATUSES)[number];
export type SubscriptionSource = (typeof SUBSCRIPTION_SOURCES)[number];
export type MultiplayerMode = (typeof MULTIPLAYER_MODES)[number];
export type Motivation = (typeof MOTIVATIONS)[number];
export type ExternalIdKey = (typeof EXTERNAL_ID_KEYS)[number];
export type BuiltinSlug = (typeof BUILTIN_SLUGS)[number];
export type PegiRating = (typeof PEGI_RATINGS)[number];

/** Coarse ages: nobody's exact age or birth year leaves the server. */
export const AGE_TIERS = [
  'child_under_7',
  'kid_7_11',
  'teen_12_15',
  'teen_16_17',
  'adult_18_plus',
  'unknown',
] as const;
export type AgeTier = (typeof AGE_TIERS)[number];

/** Games rated from this age are hidden by the parental filter. */
export const MATURE_AGE = 16;
/** Rows per call to push_library_changes and upsert_canonical_games. */
export const PUSH_BATCH_MAX = 500;
export const UPSERT_BATCH_MAX = 200;
export const TRANSLATE_TEXT_MAX = 4000;
export const MANUAL_COVER_TARGET_BYTES = 60 * 1024;
