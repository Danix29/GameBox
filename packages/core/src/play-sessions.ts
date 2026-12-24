import { z } from 'zod';
import { coverUrlSchema, gameKindSchema, motivationSchema } from './catalog.ts';
import type { GamePlaySummary, IndexedPlays } from './recommender-types.ts';
import { visibilitySchema } from './schemas.ts';

export const SESSION_PLAYERS_MAX = 30;
export const SESSION_NOTES_MAX = 2000;
export const SESSION_MINUTES_MAX = 1440;

const idSchema = z.uuid();
const timestampSchema = z.iso.datetime({ offset: true });
const shortTextSchema = z.string().trim().min(1).max(60);
const minutesSchema = z.number().int().min(1).max(SESSION_MINUTES_MAX);

export const funRatingSchema = z.number().int().min(1).max(5);
export const perceivedWeightSchema = z.number().min(1).max(5);

const resultFields = {
  profile_id: idSchema.nullable(),
  rank: z.number().int().min(1).max(32_767).nullable(),
  score: z.number().min(-9_999_999_999).max(9_999_999_999).nullable(),
  is_winner: z.boolean(),
  faction_or_role: shortTextSchema.nullable(),
  fun_rating: funRatingSchema.nullable(),
  perceived_weight: perceivedWeightSchema.nullable(),
};

const sessionFields = {
  game_id: idSchema,
  group_id: idSchema.nullable(),
  played_at: timestampSchema,
  duration_actual_min: minutesSchema.nullable(),
  difficulty_level: shortTextSchema.nullable(),
  is_coop: z.boolean(),
  coop_won: z.boolean().nullable(),
  notes: z.string().max(SESSION_NOTES_MAX).nullable(),
  visibility: visibilitySchema,
};

export const sessionPlayerInputSchema = z
  .strictObject({ ...resultFields, guest_name: z.string().trim().min(1).max(40).nullable() })
  .refine((player) => (player.profile_id === null) !== (player.guest_name === null), {
    message: 'A player is a profile or a guest',
    path: ['guest_name'],
  });

/** What log_play_session() and update_play_session() accept. */
export const playSessionInputSchema = z
  .strictObject({
    /** Made on the device, so sending it twice records one match. */
    client_id: idSchema,
    ...sessionFields,
    participants: z.array(sessionPlayerInputSchema).min(1).max(SESSION_PLAYERS_MAX),
  })
  .refine(({ is_coop, coop_won }) => is_coop || coop_won === null, { path: ['coop_won'] })
  .refine(({ visibility, group_id }) => visibility !== 'group' || group_id !== null, {
    path: ['group_id'],
  })
  .refine(
    ({ participants }) => {
      const ids = participants.flatMap(({ profile_id }) => profile_id ?? []);
      return new Set(ids).size === ids.length;
    },
    { message: 'Nobody plays twice in the same match', path: ['participants'] },
  );

/** The little that a match needs to say about its game. */
export const playedGameSchema = z.object({
  id: idSchema,
  title: z.string(),
  kind: gameKindSchema,
  cover_url: coverUrlSchema.nullable(),
  weight: z.number().nullable(),
  motivations: z.array(motivationSchema),
});

export const sessionPlayerSchema = z.object({
  id: idSchema,
  name: z.string(),
  ...resultFields,
  elo_before: z.number().int().nullable(),
  elo_after: z.number().int().nullable(),
});

export const playSessionSchema = z.object({
  id: idSchema,
  /** Only in the ones I wrote down. */
  client_id: idSchema.nullable(),
  created_by_profile_id: idSchema,
  updated_at: timestampSchema,
  ...sessionFields,
  /** Null when I may not see that game, like a private one of a friend. */
  game: playedGameSchema.nullable(),
  participants: z.array(sessionPlayerSchema),
});

/** Result of get_play_history(). */
export const playHistorySchema = z.object({
  cursor: timestampSchema,
  total: z.number().int().min(0),
  checksum: z.number().int().min(0),
  sessions: z.array(playSessionSchema),
});

/** Result of log_play_session(). */
export const loggedSessionSchema = z.object({
  session_id: idSchema,
  created: z.boolean(),
  unlocked: z.array(idSchema),
});

/** Row of get_play_summaries(). */
export const playSummaryRowSchema = z.object({
  game_id: idSchema,
  play_count: z.number().int().min(0),
  avg_fun_rating: z.number().min(1).max(5).nullable(),
  last_played_at: timestampSchema.nullable(),
});

export type SessionPlayerInput = z.infer<typeof sessionPlayerInputSchema>;
export type PlaySessionInput = z.infer<typeof playSessionInputSchema>;
export type PlayedGame = z.infer<typeof playedGameSchema>;
export type SessionPlayer = z.infer<typeof sessionPlayerSchema>;
export type PlaySession = z.infer<typeof playSessionSchema>;
export type PlayHistory = z.infer<typeof playHistorySchema>;
export type LoggedSession = z.infer<typeof loggedSessionSchema>;
export type PlaySummaryRow = z.infer<typeof playSummaryRowSchema>;

/**
 * Same sum as get_play_history(). When it differs from the one of the server, a match I used to
 * see is gone and the device has to read them all again.
 */
export function historyChecksum(sessionIds: Iterable<string>): number {
  let sum = 0;
  for (const id of sessionIds) sum += Number.parseInt(id.slice(0, 8), 16);
  return sum;
}

export interface PlayScope {
  /** The people at the table today. */
  profileIds: Iterable<string>;
  groupId?: string | null;
}

type SummarizedSession = Pick<PlaySession, 'game_id' | 'group_id' | 'played_at'> & {
  participants: readonly Pick<SessionPlayer, 'profile_id' | 'fun_rating'>[];
};

const average = (values: readonly number[]): number | null =>
  values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * What the people of today have done with each game, for recommendGames() and buildTinderDeck().
 * A match counts when someone of today played it or when it was in their group, and every match
 * weighs the same however many people rated it. Mirrors get_play_summaries(). O(players).
 */
export function buildPlaySummariesFromSessions(
  sessions: Iterable<SummarizedSession>,
  { profileIds, groupId = null }: PlayScope,
): Map<string, IndexedPlays> {
  const today = new Set(profileIds);
  const byGame = new Map<string, { count: number; ratings: number[]; last: number }>();
  for (const { game_id, group_id, played_at, participants } of sessions) {
    const isOurs =
      (groupId !== null && group_id === groupId) ||
      participants.some(({ profile_id }) => profile_id !== null && today.has(profile_id));
    if (!isOurs) continue;
    const entry = byGame.get(game_id) ?? { count: 0, ratings: [], last: -Infinity };
    const rating = average(participants.flatMap(({ fun_rating }) => fun_rating ?? []));
    entry.count += 1;
    if (rating !== null) entry.ratings.push(rating);
    entry.last = Math.max(entry.last, Date.parse(played_at));
    byGame.set(game_id, entry);
  }
  return new Map(
    [...byGame].map(([gameId, { count, ratings, last }]) => {
      const rating = average(ratings);
      return [
        gameId,
        {
          playCount: count,
          avgFunRating: rating === null ? null : Math.round(rating * 100) / 100,
          lastPlayedAt: new Date(last).toISOString(),
          lastPlayedMs: last,
        },
      ];
    }),
  );
}

export const readPlaySummaries = (rows: Iterable<PlaySummaryRow>): Map<string, GamePlaySummary> =>
  new Map(
    [...rows].map((row) => [
      row.game_id,
      {
        playCount: row.play_count,
        avgFunRating: row.avg_fun_rating,
        lastPlayedAt: row.last_played_at,
      },
    ]),
  );
