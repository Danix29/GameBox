import { z } from 'zod';
import {
  BUILTIN_SLUGS,
  GAME_KINDS,
  LIBRARY_STATUSES,
  MOTIVATIONS,
  MULTIPLAYER_MODES,
  NOISE_LEVELS,
  PEGI_RATINGS,
  PLATFORM_FAMILIES,
  SUBSCRIPTION_SOURCES,
  TABLE_SPACES,
  TEXT_DEPENDENCIES,
  TRANSLATE_TEXT_MAX,
} from './constants.ts';
import { visibilitySchema } from './schemas.ts';

const idSchema = z.uuid();
const timestampSchema = z.iso.datetime({ offset: true });
const numericIdSchema = z.string().regex(/^[1-9][0-9]{0,9}$/);
const intBetween = (min: number, max: number) => z.number().int().min(min).max(max);
const httpsUrlSchema = z.url({ protocol: /^https$/ }).max(500);

export const gameKindSchema = z.enum(GAME_KINDS);
export const libraryStatusSchema = z.enum(LIBRARY_STATUSES);
export const subscriptionSourceSchema = z.enum(SUBSCRIPTION_SOURCES);
export const multiplayerModeSchema = z.enum(MULTIPLAYER_MODES);
export const motivationSchema = z.enum(MOTIVATIONS);

export const steamIdSchema = z.string().regex(/^7656119[0-9]{10}$/);
export const bggUsernameSchema = z
  .string()
  .trim()
  .regex(/^[\p{L}\p{N}_ .-]{1,40}$/u);

/** Hosts the database accepts. Any other host could track the people who see the cover. */
const COVER_URL =
  /^https:\/\/((cdn\.(akamai|cloudflare)|shared\.(akamai|cloudflare|fastly))\.steamstatic\.com|images\.igdb\.com|cf\.geekdo-images\.com)\//;
const MANUAL_COVER = /^manual-covers\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.webp$/;

export const coverUrlSchema = z
  .string()
  .max(500)
  .refine((url) => COVER_URL.test(url) || MANUAL_COVER.test(url));

export const externalIdsSchema = z.strictObject({
  bgg_id: numericIdSchema.optional(),
  igdb_id: numericIdSchema.optional(),
  steam_appid: numericIdSchema.optional(),
  android_pkg: z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/)
    .optional(),
  /** Only on the party games of the app. Nobody can write it. */
  builtin_slug: z.enum(BUILTIN_SLUGS).optional(),
});

export const platformSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]{2,40}$/),
  name: z.string(),
  family: z.enum(PLATFORM_FAMILIES),
  sort_order: z.number().int(),
});

const playerRangeIsValid = (game: { min_players: number | null; max_players: number | null }) =>
  game.min_players === null || game.max_players === null || game.min_players <= game.max_players;
const playerRangeIssue = { message: 'The range of players is inverted', path: ['max_players'] };

const descriptiveFields = {
  kind: gameKindSchema,
  parent_game_id: idSchema.nullable(),
  standalone_playable: z.boolean(),
  title: z.string().trim().min(1).max(200),
  cover_url: coverUrlSchema.nullable(),
  min_players: intBetween(1, 999).nullable(),
  max_players: intBetween(1, 999).nullable(),
  best_players: z.array(intBetween(1, 999)).max(20).nullable(),
  min_age: intBetween(0, 21).nullable(),
  pegi_rating: z.literal(PEGI_RATINGS).nullable(),
  duration_min: intBetween(1, 10_000).nullable(),
  setup_min: intBetween(0, 1000).nullable(),
  weight: z.number().min(1).max(5).nullable(),
  motivations: z.array(motivationSchema),
  table_space: z.enum(TABLE_SPACES).nullable(),
  noise_level: z.enum(NOISE_LEVELS).nullable(),
  multiplayer_mode: multiplayerModeSchema,
  rules_pdf_url: httpsUrlSchema.nullable(),
  tutorial_video_url: httpsUrlSchema.nullable(),
  quick_rules_md: z.string().max(4000).nullable(),
};

export const gameSchema = z.object({
  id: idSchema,
  ...descriptiveFields,
  normalized_title: z.string(),
  external_ids: externalIdsSchema,
  is_custom: z.boolean(),
  is_mine: z.boolean().default(false),
  created_at: timestampSchema,
  updated_at: timestampSchema,
});

export const crossplayEntrySchema = z.object({
  game_id: idSchema,
  platform_id: z.string(),
  platform_group_id: intBetween(1, 50),
});

export const gameTranslationSchema = z.object({
  game_id: idSchema,
  lang: z.string().regex(/^[a-z]{2}$/),
  description: z.string().nullable(),
  quick_rules_md: z.string().nullable(),
  source_hash: z.string().nullable(),
  translated_at: timestampSchema,
});

/** What a person can write about a game of their own. Accepted by push_library_changes(). */
export const customGameInputSchema = z
  .strictObject({
    id: idSchema,
    ...descriptiveFields,
    description: z.string().trim().max(8000),
    crossplay: z.array(crossplayEntrySchema.omit({ game_id: true })).max(50),
  })
  .refine(playerRangeIsValid, playerRangeIssue)
  .refine((game) => game.parent_game_id !== game.id, { path: ['parent_game_id'] });

const libraryItemFields = {
  id: idSchema,
  owner_user_id: idSchema.nullable(),
  owner_group_id: idSchema.nullable(),
  game_id: idSchema,
  platform_id: z.string(),
  status: libraryStatusSchema,
  subscription_source: subscriptionSourceSchema.nullable(),
  edition_language: z.string().max(40).nullable(),
  text_dependency: z.enum(TEXT_DEPENDENCIES).nullable(),
  knows_rules: z.boolean(),
  visibility: visibilitySchema,
  personal_rating: intBetween(1, 5).nullable(),
  // Absent when reading someone else's library.
  lent_to_profile_id: idSchema.nullable().default(null),
  lent_to_name: z.string().max(60).nullable().default(null),
  notes: z.string().max(2000).nullable().default(null),
  created_at: timestampSchema,
  updated_at: timestampSchema,
  client_updated_at: timestampSchema.nullable().default(null),
  deleted_at: timestampSchema.nullable(),
};

export const libraryItemSchema = z
  .object(libraryItemFields)
  .refine((item) => (item.owner_user_id === null) !== (item.owner_group_id === null), {
    message: 'An item belongs to one person or to one group',
    path: ['owner_user_id'],
  });

const gameBundleFields = {
  games: z.array(gameSchema),
  crossplay: z.array(crossplayEntrySchema),
  translations: z.array(gameTranslationSchema),
  items: z.array(libraryItemSchema),
};

/** Result of get_library_delta(). */
export const libraryDeltaSchema = z.object({
  cursor: timestampSchema,
  group_ids: z.array(idSchema),
  platforms: z.array(platformSchema),
  ...gameBundleFields,
});

/** Result of list_profile_library(). */
export const profileLibrarySchema = z.object(gameBundleFields);

export const pushResultSchema = z.array(
  z.object({
    type: z.enum(['game', 'item']),
    id: idSchema,
    status: z.enum(['ok', 'stale', 'rejected']),
    reason: z.string().nullable(),
  }),
);

/** A game as described by an outside provider. Accepted by upsert_canonical_game(). */
export const externalGameSchema = z.object({
  kind: gameKindSchema,
  title: descriptiveFields.title,
  external_ids: externalIdsSchema.refine((ids) => Object.values(ids).some(Boolean)),
  cover_url: coverUrlSchema.nullable(),
  min_players: descriptiveFields.min_players,
  max_players: descriptiveFields.max_players,
  best_players: descriptiveFields.best_players,
  min_age: descriptiveFields.min_age,
  pegi_rating: descriptiveFields.pegi_rating,
  duration_min: descriptiveFields.duration_min,
  weight: descriptiveFields.weight,
  motivations: descriptiveFields.motivations,
  multiplayer_mode: multiplayerModeSchema,
  standalone_playable: z.boolean(),
  description: z.string().max(TRANSLATE_TEXT_MAX).nullable(),
  /** Base games this one expands, as the provider names them. */
  parents: z.array(z.object({ external_ids: externalIdsSchema, title: z.string().min(1) })),
});

export const EXTERNAL_PROVIDERS = ['bgg', 'steam', 'igdb'] as const;
export const externalProviderSchema = z.enum(EXTERNAL_PROVIDERS);

/** A library read from an outside account. */
export const externalSyncResultSchema = z.object({
  provider: externalProviderSchema,
  entries: z.array(
    z.object({
      game: externalGameSchema,
      platform_id: z.string(),
      status: libraryStatusSchema,
      personal_rating: intBetween(1, 5).nullable(),
    }),
  ),
});

/** Search results or details from an outside catalog. */
export const externalGamesSchema = z.object({
  provider: externalProviderSchema,
  games: z.array(externalGameSchema),
});

/** Names only: covers and details need a second read. */
export const bggSearchResultSchema = z.object({
  provider: z.literal('bgg'),
  results: z.array(
    z.object({
      bggId: numericIdSchema,
      title: descriptiveFields.title,
      year: intBetween(-10_000, 3000).nullable(),
      isExpansion: z.boolean(),
    }),
  ),
});

export const translateRequestSchema = z.strictObject({
  text: z.string().trim().min(1).max(TRANSLATE_TEXT_MAX),
});
export const translateResponseSchema = z.object({ text: z.string().min(1) });

export const PROXY_ERROR_CODES = [
  'UNAUTHORIZED',
  'FORBIDDEN_ORIGIN',
  'NOT_FOUND',
  'METHOD_NOT_ALLOWED',
  'INVALID_REQUEST',
  'RATE_LIMITED',
  'AUTH_NOT_CONFIGURED',
  'AUTH_UNAVAILABLE',
  'PROVIDER_NOT_CONFIGURED',
  'PROVIDER_BUSY',
  'PROVIDER_ERROR',
  'PROVIDER_QUOTA',
  'ACCOUNT_NOT_FOUND',
  'ACCOUNT_PRIVATE',
  'INTERNAL_ERROR',
  'PAYLOAD_TOO_LARGE',
  'SOFT_LIMIT_REACHED',
  'HARD_LIMIT_REACHED',
  'ADULTS_ONLY',
] as const;
export const proxyErrorSchema = z.object({
  code: z.enum(PROXY_ERROR_CODES),
  provider: z.string().optional(),
  /** Only in the two limits of photo scans. */
  canBypass: z.boolean().optional(),
  used: z.number().int().optional(),
  limit: z.number().int().optional(),
});

export type Platform = z.infer<typeof platformSchema>;
export type Game = z.infer<typeof gameSchema>;
export type GameTranslation = z.infer<typeof gameTranslationSchema>;
export type CrossplayEntry = z.infer<typeof crossplayEntrySchema>;
export type CustomGameInput = z.infer<typeof customGameInputSchema>;
export type LibraryItem = z.infer<typeof libraryItemSchema>;
export type LibraryDelta = z.infer<typeof libraryDeltaSchema>;
export type ProfileLibrary = z.infer<typeof profileLibrarySchema>;
export type PushResult = z.infer<typeof pushResultSchema>;
export type ExternalIds = z.infer<typeof externalIdsSchema>;
export type ExternalGame = z.infer<typeof externalGameSchema>;
export type ExternalProvider = z.infer<typeof externalProviderSchema>;
export type ExternalSyncResult = z.infer<typeof externalSyncResultSchema>;
export type ExternalGames = z.infer<typeof externalGamesSchema>;
export type BggSearchResult = z.infer<typeof bggSearchResultSchema>;
export type ProxyFailure = z.infer<typeof proxyErrorSchema>;
export type ProxyErrorCode = (typeof PROXY_ERROR_CODES)[number];
