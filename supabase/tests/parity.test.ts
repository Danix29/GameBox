/** The client repeats some rules of the database to work offline. Here both have to agree. */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ACHIEVEMENT_METRICS,
  achievementRuleSchema,
  activitySchema,
  buildPlaySummariesFromSessions,
  calculateMultiplayerElo,
  computeProfileStats,
  evaluateAchievements,
  historyChecksum,
  loggedSessionSchema,
  playHistorySchema,
  playSessionInputSchema,
  playSummaryRowSchema,
  readPlaySummaries,
  type AchievementMetrics,
  type AchievementRule,
  type PlayHistory,
} from '../../packages/core/src/index.ts';
import { createDatabase } from './database.ts';

let db: PGlite;
const people: string[] = [];
const games: string[] = [];
let group = '';

/** Always the same numbers, so that a failure can be repeated. */
let seed = 20261222;
const random = (max: number): number => {
  seed = (seed * 48271) % 2147483647;
  return seed % max;
};
const pick = <T>(values: readonly T[]): T => values[random(values.length)] as T;

const as = async (person: number) => {
  await db.exec('reset role');
  const { rows } = await db.query<{ auth_user_id: string }>(
    'select auth_user_id from public.profiles where id = $1', [people[person]]);
  await db.exec(`select set_config('request.jwt.claims',
    '{"sub": "${rows[0]?.auth_user_id}", "role": "authenticated"}', false); set role authenticated;`);
};
const call = async (sql: string, values: unknown[] = []): Promise<unknown> => {
  const { rows } = await db.query<{ result: unknown }>(`select ${sql} as result`, values);
  return rows[0]?.result;
};
const readHistory = async (): Promise<PlayHistory> =>
  playHistorySchema.parse(await call('public.get_play_history()'));

beforeAll(async () => {
  db = await createDatabase();
  for (const name of ['ana', 'bruno', 'carla', 'dario', 'eva']) {
    await db.query('insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), $1, $2)', [
      `${name}@test.test`, JSON.stringify({ username: name }),
    ]);
  }
  const { rows } = await db.query<{ id: string }>('select id from public.profiles order by username');
  people.push(...rows.map(({ id }) => id));
  await as(0);
  const created = await db.query<{ id: string; invite_code: string }>(`select id, invite_code from public.create_group('Mesa')`);
  group = created.rows[0]?.id ?? '';
  for (const [n, title] of ['Uno', 'Dos', 'Tres'].entries()) {
    games.push(String(await call('public.upsert_canonical_game($1)', [
      JSON.stringify({ kind: n === 2 ? 'video' : 'board', title, external_ids: { bgg_id: String(100 + n) } }),
    ])));
  }
  for (const person of [1, 2, 3, 4]) {
    await as(person);
    await db.query('select public.join_group_by_code($1)', [created.rows[0]?.invite_code]);
    // All but Eva are also friends of Ana, so Ana may see their ratings.
    if (person < 4) await db.query('select public.request_friendship($1)', [people[0]]);
  }
  await as(0);
  for (const person of [1, 2, 3]) await db.query('select public.request_friendship($1)', [people[person]]);

  // Matches arrive in any order of date, and some are edited, rated or deleted afterwards.
  await as(0);
  const sent: { id: string; input: Record<string, unknown> }[] = [];
  const makeInput = () => {
    const isCoop = random(5) === 0;
    const players = people.filter(() => random(3) > 0).slice(0, 5);
    if (players.length === 0) players.push(people[0] as string);
    const hasRanks = random(4) > 0;
    return playSessionInputSchema.parse({
      client_id: crypto.randomUUID(),
      game_id: pick(games),
      group_id: random(3) > 0 ? group : null,
      played_at: new Date(Date.UTC(2026, 9, 1) + random(60 * 24) * 3_600_000).toISOString(),
      duration_actual_min: random(4) > 0 ? 10 + random(200) : null,
      difficulty_level: null,
      is_coop: isCoop,
      coop_won: isCoop ? random(2) === 0 : null,
      notes: null,
      visibility: random(6) === 0 ? 'private' : 'friends',
      participants: [
        ...players.map((profile_id, n) => ({
          profile_id, guest_name: null, rank: hasRanks ? 1 + random(players.length) : null, score: null,
          is_winner: !hasRanks && n === 0, faction_or_role: null,
          fun_rating: random(2) ? 1 + random(5) : null, perceived_weight: random(2) ? 1 + random(400) / 100 : null,
        })),
        ...(random(3) === 0 ? [{ profile_id: null, guest_name: 'Vecino', rank: 2, score: 3.25, is_winner: false,
          faction_or_role: 'Rojo', fun_rating: 4, perceived_weight: null }] : []),
      ],
    });
  };
  for (let n = 0; n < 120; n += 1) {
    const input = makeInput();
    const { session_id } = loggedSessionSchema.parse(
      await call('public.log_play_session($1)', [JSON.stringify(input)]));
    sent.push({ id: session_id, input });
  }
  for (const { id } of sent.filter((_, n) => n % 9 === 0)) {
    await db.query('select public.delete_play_session($1)', [id]);
  }
  for (const { id } of sent.filter((_, n) => n % 9 === 4)) {
    await db.query('select public.update_play_session($1, $2)', [id, JSON.stringify(makeInput())]);
  }
}, 60_000);

afterAll(() => db.close());

describe('parity between the database and packages/core', () => {
  it('gives the same Elo after the same matches, whatever order they arrived in', async () => {
    await as(0);
    const { sessions } = await readHistory();
    const ordered = sessions
      .filter(({ visibility }) => visibility !== 'private')
      .sort((a, b) => Date.parse(a.played_at) - Date.parse(b.played_at) || (a.id < b.id ? -1 : 1));
    const ratings = new Map<string, number>();
    let rated = 0;
    for (const { id, game_id, is_coop, participants } of ordered) {
      const key = (profileId: string | null) => `${game_id}:${profileId}`;
      const changes = calculateMultiplayerElo(
        participants.flatMap(({ profile_id, rank, is_winner }) =>
          profile_id === null ? [] : [{ profileId: profile_id, elo: ratings.get(key(profile_id)) ?? 1000, rank, isWinner: is_winner }]),
        undefined,
        { isCoop: is_coop },
      );
      const stored = participants.flatMap(({ profile_id, elo_before, elo_after }) =>
        elo_after === null ? [] : [[profile_id, elo_before, elo_after]]);
      expect(new Set(stored.map(String)), id).toEqual(
        new Set(changes.map(({ profileId, before, after }) => String([profileId, before, after]))));
      for (const { profileId, after } of changes) ratings.set(key(profileId), after);
      rated += changes.length;
    }
    expect(rated).toBeGreaterThan(100);
    const activity = activitySchema.parse(await call('public.get_activity()'));
    for (const { profile_id, game_id, elo } of activity.ratings) {
      expect(elo).toBe(ratings.get(`${game_id}:${profile_id}`) ?? 1000);
    }
  });

  it('counts the same wins and streaks', async () => {
    await as(0);
    const { sessions } = await readHistory();
    const { ratings } = activitySchema.parse(await call('public.get_activity()'));
    const shared = sessions.filter(({ visibility }) => visibility !== 'private');
    expect(new Set(ratings.map(({ profile_id }) => profile_id))).toEqual(new Set(people.slice(0, 4)));
    for (const rating of ratings) {
      const ofGame = shared.filter(({ game_id }) => game_id === rating.game_id);
      const { competitive } = computeProfileStats(ofGame, ratings, [], rating.profile_id);
      expect([competitive.gamesPlayed, competitive.wins, competitive.bestStreak, competitive.currentStreak]).toEqual(
        [rating.games_played, rating.wins, rating.best_win_streak, rating.current_win_streak]);
    }
  });

  it('sums the history up in the same way', async () => {
    for (const person of [0, 2]) {
      await as(person);
      const { sessions, checksum, total } = await readHistory();
      expect([historyChecksum(sessions.map(({ id }) => id)), sessions.length]).toEqual([checksum, total]);
      for (const [profileIds, groupId] of [[[people[0]], null], [[people[1], people[2]], group], [[], group]] as [string[], string | null][]) {
        const rows = playSummaryRowSchema.array().parse(
          (await db.query('select game_id, play_count, avg_fun_rating::float8, last_played_at::text::timestamptz from public.get_play_summaries($1, $2, $3)',
            [games, profileIds, groupId])).rows.map((row) => ({ ...(row as object), last_played_at: (row as { last_played_at: Date }).last_played_at.toISOString() })));
        const mine = buildPlaySummariesFromSessions(sessions, { profileIds, groupId });
        const server = readPlaySummaries(rows);
        expect(mine.size).toBe(server.size);
        for (const [gameId, summary] of server) expect(mine.get(gameId)).toMatchObject(summary);
      }
    }
  });

  it('keeps the averages of the group equal to those of its matches', async () => {
    await as(0);
    const { sessions } = await readHistory();
    const { rows } = await db.query<{ game_id: string; avg_duration_min: number; avg_weight: string; sample_count: number }>(
      'select * from public.game_community_overrides');
    expect(rows).toHaveLength(3);
    const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    for (const row of rows) {
      const ours = sessions.filter(({ game_id, group_id, visibility }) =>
        game_id === row.game_id && group_id === group && visibility !== 'private');
      expect(row.sample_count).toBe(ours.length);
      expect(Math.abs(row.avg_duration_min - mean(ours.flatMap(({ duration_actual_min }) => duration_actual_min ?? [])))).toBeLessThanOrEqual(0.5);
      expect(Math.abs(Number(row.avg_weight) - mean(ours.flatMap(({ participants }) => participants.flatMap(({ perceived_weight }) => perceived_weight ?? []))))).toBeLessThanOrEqual(0.0051);
    }
  });

  it('accepts the same rules and decides the same with them', async () => {
    await db.exec('reset role');
    const makeRule = (depth: number): AchievementRule => {
      if (depth === 3 || random(2) === 0) {
        return { metric: pick(ACHIEVEMENT_METRICS), op: pick(['>=', '==', '<='] as const), value: random(4) };
      }
      const children = Array.from({ length: 1 + random(3) }, () => makeRule(depth + 1));
      return random(2) ? { all: children } : { any: children };
    };
    const broken: unknown[] = [
      null, 1, 'x', [], {}, { all: [] }, { any: {} }, { metric: 'total_plays' }, { metric: 'x', op: '>=', value: 1 },
      { metric: 'total_plays', op: '>', value: 1 }, { metric: 'total_plays', op: '>=', value: 1.5 },
      { metric: 'total_plays', op: '>=', value: 1e6 }, { metric: null, op: null, value: null },
      { metric: 'total_plays', op: '>=', value: 1, more: 1 }, { all: [1] }, { all: null },
      { all: [{ any: [{ all: [{ metric: 'total_plays', op: '>=', value: 1 }] }] }] },
      { all: Array.from({ length: 6 }, () => ({ metric: 'total_plays', op: '>=', value: 1 })) },
    ];
    for (const rule of [...broken, ...Array.from({ length: 60 }, () => makeRule(1))]) {
      const isValid = achievementRuleSchema.safeParse(rule).success;
      expect(await call('private.is_achievement_rule($1::jsonb)', [JSON.stringify(rule)]), JSON.stringify(rule)).toBe(isValid);
      if (!isValid) continue;
      const metrics = Object.fromEntries(ACHIEVEMENT_METRICS.map((metric) => [metric, random(4)])) as AchievementMetrics;
      const { unlocked } = evaluateAchievements([{ id: 'x', rule: rule as AchievementRule }], { metrics, unlockedIds: new Set() });
      expect(await call('private.rule_holds($1::jsonb, $2::jsonb)', [JSON.stringify(rule), JSON.stringify(metrics)])).toBe(unlocked.length === 1);
    }
  });

  it('unlocks on the server exactly what the client believes fulfilled', async () => {
    await as(1);
    await call('public.evaluate_my_achievements()');
    const { achievements, unlocked, metrics } = activitySchema.parse(await call('public.get_activity()'));
    expect(achievements.length).toBeGreaterThanOrEqual(24);
    const { unlocked: fulfilled } = evaluateAchievements(
      achievements.map(({ id, rule_json, metrics: own }) => ({ id, rule: rule_json, metrics: own })),
      { metrics, unlockedIds: new Set() },
    );
    expect(unlocked.map(({ achievement_id }) => achievement_id)).toEqual(expect.arrayContaining(fulfilled));
  });
});
