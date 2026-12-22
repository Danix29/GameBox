import { describe, expect, it } from 'vitest';
import {
  buildPlaySummariesFromSessions,
  buildRecommenderCandidates,
  DEFAULT_RECOMMENDER_FILTERS,
  historyChecksum,
  playHistorySchema,
  playSessionInputSchema,
  readPlaySummaries,
  recommendGames,
  tinderPoolSchema,
  type PlaySessionInput,
} from '../src/index.ts';
import { GROUP, makeGame, makeItem, makeParticipant, makePlayer, makeSession, ME, uuid } from './fixtures.ts';

const FRIEND = uuid(0xc);
const STRANGER = uuid(0xd);
const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T20:00:00.000Z`;

const input: PlaySessionInput = {
  client_id: uuid(0x700),
  game_id: uuid(1),
  group_id: null,
  played_at: at(20),
  duration_actual_min: 45,
  difficulty_level: null,
  is_coop: false,
  coop_won: null,
  notes: null,
  visibility: 'friends',
  participants: [
    { profile_id: ME, guest_name: null, rank: 1, score: 10.5, is_winner: true, faction_or_role: null, fun_rating: 5, perceived_weight: 2.5 },
    { profile_id: null, guest_name: 'Vecino', rank: 2, score: null, is_winner: false, faction_or_role: 'Rojo', fun_rating: null, perceived_weight: null },
  ],
};
const [first, second] = input.participants as [PlaySessionInput['participants'][0], PlaySessionInput['participants'][0]];

describe('playSessionInputSchema', () => {
  it('accepts a match', () => {
    expect(playSessionInputSchema.parse(input)).toEqual(input);
  });
  it.each<[string, Partial<Record<keyof PlaySessionInput, unknown>>]>([
    ['nobody', { participants: [] }],
    ['the same person twice', { participants: [first, first] }],
    ['a player who is both', { participants: [{ ...first, guest_name: 'X' }] }],
    ['a player who is neither', { participants: [{ ...second, guest_name: null }] }],
    ['a rating over 5', { participants: [{ ...first, fun_rating: 6 }] }],
    ['a weight under 1', { participants: [{ ...first, perceived_weight: 0.5 }] }],
    ['a day and a minute', { duration_actual_min: 1441 }],
    ['a cooperative result in a competitive match', { coop_won: true }],
    ['a group visibility without a group', { visibility: 'group' }],
    ['unknown fields', { created_by_profile_id: ME }],
  ])('refuses %s', (_, changes) => {
    expect(playSessionInputSchema.safeParse({ ...input, ...changes }).success).toBe(false);
  });
  it('accepts guests with the same name', () => {
    expect(playSessionInputSchema.safeParse({ ...input, participants: [second, second] }).success).toBe(true);
  });
});

describe('historyChecksum', () => {
  it('adds up the start of each id, in any order', () => {
    expect(historyChecksum([])).toBe(0);
    expect(historyChecksum([uuid(1), 'ffffffff-0000-4000-8000-000000000000'])).toBe(0x3f0c5a52 + 0xffffffff);
    const history = { cursor: at(1), total: 1, checksum: historyChecksum([uuid(1)]), sessions: [makeSession()] };
    expect(playHistorySchema.parse(history)).toEqual(history);
  });
});

describe('buildPlaySummariesFromSessions', () => {
  const rated = (id: string, fun: number | null) => makePlayer({ profile_id: id, fun_rating: fun });

  it('counts the matches of the people of today, each with the same weight', () => {
    const summaries = buildPlaySummariesFromSessions(
      [
        makeSession({ played_at: at(3), participants: [rated(ME, 5), rated(FRIEND, 4), rated(STRANGER, null)] }),
        makeSession({ played_at: at(9), participants: [rated(FRIEND, 2)] }),
        makeSession({ played_at: at(5), participants: [rated(ME, null)] }),
        makeSession({ played_at: at(20), participants: [rated(STRANGER, 1)] }),
        makeSession({ game_id: uuid(2), played_at: at(1), participants: [rated(ME, null)] }),
      ],
      { profileIds: [ME, FRIEND] },
    );
    expect(summaries).toEqual(
      new Map([
        [uuid(1), { playCount: 3, avgFunRating: 3.25, lastPlayedAt: at(9), lastPlayedMs: Date.parse(at(9)) }],
        [uuid(2), { playCount: 1, avgFunRating: null, lastPlayedAt: at(1), lastPlayedMs: Date.parse(at(1)) }],
      ]),
    );
  });

  it('adds the ones of the group, whoever played', () => {
    const sessions = [
      makeSession({ group_id: GROUP, participants: [rated(STRANGER, 3)] }),
      makeSession({ participants: [makePlayer({ profile_id: null })] }),
    ];
    expect(buildPlaySummariesFromSessions(sessions, { profileIds: [ME] }).size).toBe(0);
    expect(buildPlaySummariesFromSessions(sessions, { profileIds: [], groupId: GROUP }).get(uuid(1))?.playCount).toBe(1);
  });

  it('changes what is recommended: new, second chance, then neither, and the pause', () => {
    const now = new Date(at(20));
    const scoreAfter = (...days: number[]) => {
      const plays = buildPlaySummariesFromSessions(
        days.map((day) => makeSession({ played_at: at(day) })),
        { profileIds: [ME] },
      );
      const candidates = buildRecommenderCandidates({
        items: [makeItem()],
        games: new Map([[uuid(1), makeGame()]]),
        crossplay: new Map(),
        plays,
      });
      const [result] = recommendGames(candidates, [makeParticipant(), makeParticipant({ id: FRIEND }), makeParticipant({ id: STRANGER })], DEFAULT_RECOMMENDER_FILTERS, now);
      return { codes: result?.reasons.map(({ code }) => code) ?? [], cooldown: result?.breakdown.cooldown };
    };
    expect(scoreAfter().codes).toContain('unplayed');
    expect(scoreAfter(1).codes).toContain('second_chance');
    expect(scoreAfter(1, 2).codes).not.toContain('second_chance');
    expect(scoreAfter(1).cooldown).toBe(0);
    const [week, twoDays] = [scoreAfter(15).cooldown ?? 0, scoreAfter(19).cooldown ?? 0];
    expect(week).toBeLessThan(0);
    expect(twoDays).toBeLessThan(week);
  });
});

describe('readPlaySummaries', () => {
  it('reads what the server summed up for a room', () => {
    const row = { game_id: uuid(1), play_count: 2, avg_fun_rating: 4.5, last_played_at: at(3) };
    const pool = { copies: [], games: [], crossplay: [], overrides: [] };
    expect(tinderPoolSchema.parse(pool).plays).toEqual([]);
    expect(readPlaySummaries(tinderPoolSchema.parse({ ...pool, plays: [row] }).plays)).toEqual(
      new Map([[uuid(1), { playCount: 2, avgFunRating: 4.5, lastPlayedAt: at(3) }]]),
    );
  });
});
