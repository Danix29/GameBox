import * as z from 'zod/mini';
import { coverUrlSchema, gameKindSchema, motivationSchema } from './catalog.ts';
import type { GamePlaySummary, IndexedPlays } from './recommender-types.ts';
import { visibilitySchema } from './schemas.ts';

export const SESSION_PLAYERS_MAX = 30;
export const SESSION_NOTES_MAX = 2000;
export const SESSION_MINUTES_MAX = 1440;

const idSchema = z.uuid();
const timestampSchema = z.iso.datetime({ offset: true });
const shortTextSchema = z.string().check(z.trim(), z.minLength(1), z.maxLength(60));
const minutesSchema = z.int().check(z.gte(1), z.lte(SESSION_MINUTES_MAX));

export const funRatingSchema = z.int().check(z.gte(1), z.lte(5));
export const perceivedWeightSchema = z.number().check(z.gte(1), z.lte(5));

const resultFields = {
  profile_id: z.nullable(idSchema),
  rank: z.nullable(z.int().check(z.gte(1), z.lte(32_767))),
  score: z.nullable(z.number().check(z.gte(-9_999_999_999), z.lte(9_999_999_999))),
  is_winner: z.boolean(),
  faction_or_role: z.nullable(shortTextSchema),
  fun_rating: z.nullable(funRatingSchema),
  perceived_weight: z.nullable(perceivedWeightSchema),
};

const sessionFields = {
  game_id: idSchema,
  group_id: z.nullable(idSchema),
  played_at: timestampSchema,
  duration_actual_min: z.nullable(minutesSchema),
  difficulty_level: z.nullable(shortTextSchema),
  is_coop: z.boolean(),
  coop_won: z.nullable(z.boolean()),
  notes: z.nullable(z.string().check(z.maxLength(SESSION_NOTES_MAX))),
  visibility: visibilitySchema,
};

export const sessionPlayerInputSchema = z.strictObject({ ...resultFields, guest_name: z.nullable(z.string().check(z.trim(), z.minLength(1), z.maxLength(40))) }).check(z.refine((player) => (player.profile_id === null) !== (player.guest_name === null), {
  message: 'A player is a profile or a guest',
  path: ['guest_name'],
}));

/** What log_play_session() and update_play_session() accept. */
export const playSessionInputSchema = z.strictObject({
  /** Made on the device, so sending it twice records one match. */
  client_id: idSchema,
  ...sessionFields,
  participants: z.array(sessionPlayerInputSchema).check(z.minLength(1), z.maxLength(SESSION_PLAYERS_MAX)),
}).check(z.refine(({ is_coop, coop_won }) => is_coop || coop_won === null, { path: ['coop_won'] }), z.refine(({ visibility, group_id }) => visibility !== 'group' || group_id !== null, {
  path: ['group_id'],
}), z.refine(({ participants }) => {
    const ids = participants.flatMap(({ profile_id }) => profile_id ?? []);
    return new Set(ids).size === ids.length;
  }, { message: 'Nobody plays twice in the same match', path: ['participants'] }));

/** The little that a match needs to say about its game. */
export const playedGameSchema = z.object({
  id: idSchema,
  title: z.string(),
  kind: gameKindSchema,
  cover_url: z.nullable(coverUrlSchema),
  weight: z.nullable(z.number()),
  motivations: z.array(motivationSchema),
});

export const sessionPlayerSchema = z.object({
  id: idSchema,
  name: z.string(),
  ...resultFields,
  elo_before: z.nullable(z.int()),
  elo_after: z.nullable(z.int()),
});

export const playSessionSchema = z.object({
  id: idSchema,
  /** Only in the ones I wrote down. */
  client_id: z.nullable(idSchema),
  created_by_profile_id: idSchema,
  updated_at: timestampSchema,
  ...sessionFields,
  /** Null when I may not see that game, like a private one of a friend. */
  game: z.nullable(playedGameSchema),
  participants: z.array(sessionPlayerSchema),
});

/** Result of get_play_history(). */
export const playHistorySchema = z.object({
  cursor: timestampSchema,
  total: z.int().check(z.gte(0)),
  checksum: z.int().check(z.gte(0)),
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
  play_count: z.int().check(z.gte(0)),
  avg_fun_rating: z.nullable(z.number().check(z.gte(1), z.lte(5))),
  last_played_at: z.nullable(timestampSchema),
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
