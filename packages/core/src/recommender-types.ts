import * as z from 'zod/mini';
import {
  crossplayEntrySchema,
  gameKindSchema,
  gameSchema,
  libraryItemSchema,
  motivationSchema,
  type Game,
  type LibraryItem,
} from './catalog.ts';
import { AGE_TIERS, NOISE_LEVELS, TABLE_SPACES, TEXT_DEPENDENCIES } from './constants.ts';
import type { CrossplayMatrix } from './crossplay.ts';
import { experienceLevelSchema } from './schemas.ts';
import type { GameSpecs } from './specs.ts';

/** The longest that a filter accepts, here and in the database. */
export const FILTER_MINUTES_MAX = 10_000;
const minutesSchema = z.int().check(z.gte(0), z.lte(FILTER_MINUTES_MAX));

export const ageTierSchema = z.enum(AGE_TIERS);

/** Result of get_participants_recommender_meta(). */
export const participantMetaSchema = z.object({
  profile_id: z.uuid(),
  experience_level: experienceLevelSchema,
  age_tier: ageTierSchema,
});

export const communityOverrideSchema = z.object({
  group_id: z.uuid(),
  game_id: z.uuid(),
  avg_duration_min: z.nullable(z.int().check(z.gte(1))),
  avg_weight: z.nullable(z.number().check(z.gte(1), z.lte(5))),
  sample_count: z.int().check(z.gte(0)),
});

/** Result of get_recommender_pool(). */
export const recommenderPoolSchema = z.object({
  items: z.array(libraryItemSchema),
  games: z.array(gameSchema),
  crossplay: z.array(crossplayEntrySchema),
  overrides: z.array(communityOverrideSchema),
});

/** Someone who plays today: with an account, a ghost or a guest typed by hand. */
export const recommenderParticipantSchema = z.object({
  id: z.string().check(z.minLength(1)),
  name: z.string().check(z.minLength(1)),
  ageTier: ageTierSchema,
  /** Exact age when someone typed it. Wins over the tier. */
  age: z.nullable(z.int().check(z.gte(0), z.lte(120))),
  experienceLevel: z.nullable(experienceLevelSchema),
  /** Whether their library is part of the pool, so a missing copy means something. */
  hasLibrary: z.boolean(),
});

export const recommenderFiltersSchema = z.object({
  /** Players at the table. Null counts the participants. */
  playerCount: z.nullable(z.int().check(z.gte(1), z.lte(999))),
  motivations: z.array(motivationSchema),
  /** Null turns it on when a minor plays. */
  parentalFilter: z.nullable(z.boolean()),
  /** Empty means any kind. */
  kinds: z.array(gameKindSchema),
  maxDurationMin: z.nullable(minutesSchema),
  maxSetupMin: z.nullable(minutesSchema),
  /** The table there is: games that need a larger one are left out. */
  tableSpace: z.nullable(z.enum(TABLE_SPACES)),
  /** The most noise that is fine here. */
  noiseLevel: z.nullable(z.enum(NOISE_LEVELS)),
  maxTextDependency: z.nullable(z.enum(TEXT_DEPENDENCIES)),
  includeSubscriptions: z.boolean(),
  includeFamilyShared: z.boolean(),
  includeUnofficialLocal: z.boolean(),
  requireKnowsRules: z.boolean(),
  onlyCompleteCopies: z.boolean(),
  missingCopyPenalty: z.number().check(z.gte(0), z.lte(100)),
  /** Replaces the experience of every participant. */
  experienceLevel: z.nullable(experienceLevelSchema),
  showOutOfRange: z.boolean(),
  pileOfShameMode: z.boolean(),
  /** The party games of the app, which need no copy. */
  includeBuiltinParty: z.boolean(),
});

/** What the people of today have done with a game, from the matches I may see. */
export const gamePlaySummarySchema = z.object({
  playCount: z.int().check(z.gte(0)),
  avgFunRating: z.nullable(z.number().check(z.gte(1), z.lte(5))),
  lastPlayedAt: z.nullable(z.iso.datetime({ offset: true })),
});

export type ParticipantMeta = z.infer<typeof participantMetaSchema>;
export type CommunityOverride = z.infer<typeof communityOverrideSchema>;
export type RecommenderPool = z.infer<typeof recommenderPoolSchema>;
export type RecommenderParticipant = z.infer<typeof recommenderParticipantSchema>;
export type RecommenderFilters = z.infer<typeof recommenderFiltersSchema>;
export type GamePlaySummary = z.infer<typeof gamePlaySummarySchema>;

export const DEFAULT_RECOMMENDER_FILTERS: Readonly<RecommenderFilters> = {
  playerCount: null,
  motivations: [],
  parentalFilter: null,
  kinds: ['board', 'video', 'party'],
  maxDurationMin: null,
  maxSetupMin: null,
  tableSpace: null,
  noiseLevel: null,
  maxTextDependency: null,
  includeSubscriptions: true,
  includeFamilyShared: true,
  includeUnofficialLocal: true,
  requireKnowsRules: false,
  onlyCompleteCopies: false,
  missingCopyPenalty: 10,
  experienceLevel: null,
  showOutOfRange: false,
  pileOfShameMode: false,
  includeBuiltinParty: false,
};

/** The history as the engine reads it, with the date already in milliseconds. */
export interface IndexedPlays extends GamePlaySummary {
  lastPlayedMs: number | null;
}

/** What the engine needs from a library item. A room gives no more than this. */
export type PlayableCopy = Pick<
  LibraryItem,
  | 'game_id'
  | 'owner_user_id'
  | 'platform_id'
  | 'status'
  | 'subscription_source'
  | 'text_dependency'
  | 'knows_rules'
  | 'deleted_at'
>;

/** One game with every copy that the chosen libraries hold. */
export interface GameCopies {
  game: Game;
  copies: PlayableCopy[];
}

export interface RecommenderCandidate extends GameCopies {
  /** Expansions in the pool that need this game. */
  expansions: GameCopies[];
  crossplay: CrossplayMatrix;
  override: Pick<CommunityOverride, 'avg_duration_min' | 'avg_weight' | 'sample_count'> | null;
  /** Null while nobody has recorded a match. */
  plays: IndexedPlays | null;
}

export type ReasonCode =
  | 'motivations'
  | 'best_players'
  | 'duration_fit'
  | 'quick_setup'
  | 'knows_rules'
  | 'expansion'
  | 'unplayed'
  | 'second_chance'
  | 'group_favorite'
  | 'group_data';

export type WarningCode =
  | 'missing_copy'
  | 'age_stretch'
  | 'complexity_stretch'
  | 'out_of_range'
  | 'flopped'
  | 'played_recently'
  | 'unknown_players'
  | 'unknown_duration';

export interface RecommendationReason {
  code: ReasonCode;
  message: string;
}

export interface RecommendationWarning {
  code: WarningCode;
  message: string;
  /** Who it is about: who lacks a copy, or who will find the game hard. */
  participantIds: string[];
  /** With a missing copy, the platforms that would work. Empty when any would. */
  platformIds: string[];
}

/** Points by concept. Their sum, rounded and kept within 0 and 100, is the score. */
export interface ScoreBreakdown {
  /** Everyone fits and the game passes every filter. */
  fit: number;
  novelty: number;
  motivations: number;
  bestPlayers: number;
  duration: number;
  setup: number;
  knowsRules: number;
  cooldown: number;
  age: number;
  complexity: number;
  copies: number;
}

export interface RecommendationResult {
  game: Game;
  /** With the expansions available today and the averages of the group. */
  specs: GameSpecs;
  score: number;
  playCount: number;
  breakdown: ScoreBreakdown;
  reasons: RecommendationReason[];
  warnings: RecommendationWarning[];
  isOutOfRange: boolean;
}
