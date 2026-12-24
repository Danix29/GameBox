import * as z from 'zod/mini';
import {
  crossplayEntrySchema,
  gameSchema,
  libraryStatusSchema,
  subscriptionSourceSchema,
} from './catalog.ts';
import { TEXT_DEPENDENCIES } from './constants.ts';
import { playSummaryRowSchema } from './play-sessions.ts';
import {
  ageTierSchema,
  communityOverrideSchema,
  recommenderFiltersSchema,
  type PlayableCopy,
  type RecommendationResult,
  type RecommendationWarning,
} from './recommender-types.ts';
import { experienceLevelSchema } from './schemas.ts';

export const TINDER_MODES = ['live', 'async', 'pass_and_play'] as const;
export const TINDER_STATUSES = [
  'configuring',
  'swiping',
  'tiebreak',
  'finished',
  'cancelled',
] as const;
export const TINDER_VOTES = ['no', 'yes', 'superlike', 'veto'] as const;
/** The three ways out when the cards run out without a match. */
export const TIEBREAK_ACTIONS = ['top3', 'relax', 'roulette'] as const;
export const VETOES_MAX = 2;
export const ROOM_CODE_LENGTH = 10;

const idSchema = z.uuid();
const timestampSchema = z.iso.datetime({ offset: true });
const countSchema = z.int().check(z.gte(0));

export const tinderModeSchema = z.enum(TINDER_MODES);
export const tinderStatusSchema = z.enum(TINDER_STATUSES);
export const tinderVoteKindSchema = z.enum(TINDER_VOTES);
export const tiebreakActionSchema = z.enum(TIEBREAK_ACTIONS);
export const matchThresholdSchema = z.int().check(z.gte(51), z.lte(100));
export const vetoesPerPlayerSchema = z.int().check(z.gte(0), z.lte(VETOES_MAX));
export const roomCodeSchema = z.string().check(z.trim(), z.toUpperCase(), z.regex(/^[A-HJ-NP-Z2-9]{10}$/));

/** Mirrors private.check_tinder_filters(): a room counts its own players. */
export const tinderFilterPatchSchema = z.strictObject(
  z.partial(z.omit(recommenderFiltersSchema, { playerCount: true })).shape,
);

export const tinderRoomSchema = z.object({
  id: idSchema,
  code: roomCodeSchema,
  group_id: z.nullable(idSchema),
  mode: tinderModeSchema,
  status: tinderStatusSchema,
  active_filters: tinderFilterPatchSchema,
  deck_version: z.int(),
  deck_game_ids: z.array(idSchema),
  deck_ready: z.boolean(),
  match_threshold_pct: matchThresholdSchema,
  vetoes_per_player: vetoesPerPlayerSchema,
  matched_game_id: z.nullable(idSchema),
  expires_at: z.nullable(timestampSchema),
});

export const tinderParticipantSchema = z.object({
  id: idSchema,
  /** Null for a guest, who plays but does not vote. */
  profile_id: z.nullable(idSchema),
  name: z.string(),
  is_host: z.boolean(),
  age_tier: ageTierSchema,
  /** Null when I may not know it. */
  experience_level: z.nullable(experienceLevelSchema),
  joined_at: timestampSchema,
});

export const tinderVoteSchema = z.object({ game_id: idSchema, vote: tinderVoteKindSchema });

export const tinderFilterProposalSchema = z.object({
  id: idSchema,
  proposer_profile_id: idSchema,
  proposed_patch: tinderFilterPatchSchema,
  summary: z.nullable(z.string()),
  status: z.enum(['open', 'accepted', 'rejected', 'expired']),
  created_at: timestampSchema,
  approve_count: countSchema,
  reject_count: countSchema,
  my_vote: z.nullable(z.boolean()),
});

/** Result of get_tinder_room(). */
export const tinderRoomViewSchema = z.object({
  room: tinderRoomSchema,
  group_name: z.nullable(z.string()),
  my_participant_id: idSchema,
  is_host: z.boolean(),
  has_minor: z.boolean(),
  /** Only the host gets them. */
  libraries: z.nullable(z.object({ profile_ids: z.array(idSchema), group_ids: z.array(idSchema) })),
  participants: z.array(tinderParticipantSchema),
  proposals: z.array(tinderFilterProposalSchema),
  my_votes: z.array(tinderVoteSchema),
  vetoes_left: countSchema,
  matched_game: z.nullable(gameSchema),
});

/** Result of get_tinder_room_pool(). The owner is null when I could not see that copy myself. */
export const tinderPoolSchema = z.object({
  copies: z.array(
    z.pipe(z.object({
      game_id: idSchema,
      owner_user_id: z.nullable(idSchema),
      platform_id: z.string(),
      status: libraryStatusSchema,
      subscription_source: z.nullable(subscriptionSourceSchema),
      text_dependency: z.nullable(z.enum(TEXT_DEPENDENCIES)),
      knows_rules: z.boolean(),
    }), z.transform((copy): PlayableCopy => ({ ...copy, deleted_at: null }))),
  ),
  games: z.array(gameSchema),
  crossplay: z.array(crossplayEntrySchema),
  overrides: z.array(communityOverrideSchema),
  /** Only from matches I could already see. */
  plays: z._default(z.array(playSummaryRowSchema), []),
});

/** Result of get_tinder_room_progress(). What was voted stays null until the voting ends. */
export const tinderProgressSchema = z.object({
  status: tinderStatusSchema,
  deck_version: z.int(),
  matched_game_id: z.nullable(idSchema),
  total_participants: countSchema,
  games: z.array(
    z.object({
      game_id: idSchema,
      voted_count: countSchema,
      vetoed: z.boolean(),
      matched: z.boolean(),
      yes_count: z.nullable(countSchema),
      superlike_count: z.nullable(countSchema),
    }),
  ),
  people: z.array(z.object({ participant_id: idSchema, voted_count: countSchema })),
});

/** Row of list_my_tinder_rooms(). */
export const tinderRoomSummarySchema = z.object({
  id: idSchema,
  mode: tinderModeSchema,
  status: tinderStatusSchema,
  is_host: z.boolean(),
  host_name: z.string(),
  group_name: z.nullable(z.string()),
  players: countSchema,
  deck_size: countSchema,
  my_votes: countSchema,
  matched_title: z.nullable(z.string()),
  expires_at: z.nullable(timestampSchema),
  updated_at: timestampSchema,
});

/** Result of cast_tinder_vote(). */
export const tinderVoteResultSchema = z.object({
  status: tinderStatusSchema,
  matched_game_id: z.nullable(idSchema),
  vetoes_left: countSchema,
});

export type TinderMode = z.infer<typeof tinderModeSchema>;
export type TinderStatus = z.infer<typeof tinderStatusSchema>;
export type TinderVoteKind = z.infer<typeof tinderVoteKindSchema>;
export type TiebreakAction = z.infer<typeof tiebreakActionSchema>;
export type TinderFilterPatch = z.infer<typeof tinderFilterPatchSchema>;
export type TinderRoom = z.infer<typeof tinderRoomSchema>;
export type TinderParticipant = z.infer<typeof tinderParticipantSchema>;
export type TinderVote = z.infer<typeof tinderVoteSchema>;
export type TinderFilterProposal = z.infer<typeof tinderFilterProposalSchema>;
export type TinderRoomView = z.infer<typeof tinderRoomViewSchema>;
export type TinderPool = z.infer<typeof tinderPoolSchema>;
export type TinderProgress = z.infer<typeof tinderProgressSchema>;
export type TinderRoomSummary = z.infer<typeof tinderRoomSummarySchema>;
export type TinderVoteResult = z.infer<typeof tinderVoteResultSchema>;

/** A card: the recommendation, with what needs saying aloud apart from the rest. */
export interface TinderDeckItem extends RecommendationResult {
  /** «Ya lo jugasteis hace X días, ¿por qué no probáis otro?» */
  cooldownNotice: string | null;
  /** A missing copy, a challenge for someone young, data that nobody knows. */
  alerts: RecommendationWarning[];
}
