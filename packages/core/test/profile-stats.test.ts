import { describe, expect, it } from 'vitest';
import {
  computeProfileStats,
  daysUntilDue,
  isLendable,
  isOpenBorrow,
  nextBorrowSteps,
  NOTIFICATION_KINDS,
  PUSH_CATEGORIES,
  PUSH_CATEGORY_OF,
  type PlayerRating,
  type PlaySession,
  type SessionPlayer,
} from '../src/index.ts';
import { makeItem, makePlayer, makeSession, ME, uuid } from './fixtures.ts';

const FRIEND = uuid(0xc);
const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T20:00:00.000Z`;
let counter = 0;
const played = (
  day: number,
  me: Partial<SessionPlayer> = {},
  changes: Partial<PlaySession> = {},
): PlaySession => {
  counter += 1;
  return makeSession({
    id: uuid(0x1000 + counter),
    played_at: at(day),
    participants: [makePlayer(me), makePlayer({ profile_id: FRIEND })],
    ...changes,
  });
};
const rating = (changes: Partial<PlayerRating> = {}): PlayerRating => ({
  profile_id: ME,
  game_id: uuid(1),
  elo: 1016,
  games_played: 3,
  wins: 2,
  coop_played: 0,
  coop_wins: 0,
  current_win_streak: 1,
  best_win_streak: 2,
  updated_at: at(1),
  ...changes,
});

describe('computeProfileStats', () => {
  it('is empty without matches', () => {
    expect(computeProfileStats([], [], [], ME)).toEqual({
      family: {
        totalPlays: 0,
        minutes: 0,
        uniqueGames: 0,
        coopPercent: null,
        noveltyStreak: 0,
        topByFun: [],
        toRescue: [],
      },
      competitive: { gamesPlayed: 0, wins: 0, winPercent: null, bestStreak: 0, currentStreak: 0, byGame: [] },
    });
  });

  it('only counts the matches of that person', () => {
    const others = played(1, {}, { participants: [makePlayer({ profile_id: FRIEND })] });
    const { family } = computeProfileStats(
      [others, played(2, {}, { duration_actual_min: 50, is_coop: true }), played(3)],
      [],
      [],
      ME,
    );
    expect(family).toMatchObject({ totalPlays: 2, minutes: 50, uniqueGames: 1, coopPercent: 50 });
  });

  it('follows the novelties in order of date', () => {
    const of = (...days: [number, number][]) =>
      computeProfileStats(days.map(([day, game]) => played(day, {}, { game_id: uuid(game) })), [], [], ME).family
        .noveltyStreak;
    expect(of([1, 1], [2, 2], [3, 3])).toBe(3);
    expect(of([3, 1], [1, 1], [4, 2])).toBe(1);
    expect(of([1, 1], [2, 1])).toBe(0);
  });

  it('ranks the games by fun and leaves out the ones nobody rated', () => {
    const { topByFun } = computeProfileStats(
      [
        played(1, { fun_rating: 5 }),
        played(2, { fun_rating: 4 }),
        played(3),
        played(4, { fun_rating: 5 }, { game_id: uuid(2) }),
        played(5, {}, { game_id: uuid(3) }),
        ...[9, 8, 7, 6].flatMap((game) => [
          played(6, { fun_rating: 3 }, { game_id: uuid(game) }),
          ...(game === 7 ? [played(7, {}, { game_id: uuid(game) })] : []),
        ]),
      ],
      [],
      [],
      ME,
    ).family;
    expect(topByFun).toEqual([
      { gameId: uuid(2), fun: 5, plays: 1 },
      { gameId: uuid(1), fun: 4.5, plays: 3 },
      { gameId: uuid(7), fun: 3, plays: 2 },
      { gameId: uuid(6), fun: 3, plays: 1 },
      { gameId: uuid(8), fun: 3, plays: 1 },
    ]);
  });

  it('proposes the games of the shelf that were never played, pending ones first', () => {
    const { toRescue } = computeProfileStats(
      [played(1)],
      [],
      [
        makeItem({ game_id: uuid(1) }),
        makeItem({ game_id: uuid(2) }),
        makeItem({ game_id: uuid(3), status: 'backlog' }),
        makeItem({ game_id: uuid(2), status: 'backlog' }),
        ...(['wishlist', 'sold_lost', 'lent_out', 'completed', 'playing'] as const).map((status, n) =>
          makeItem({ game_id: uuid(20 + n), status }),
        ),
        makeItem({ game_id: uuid(30), owner_user_id: FRIEND }),
        makeItem({ game_id: uuid(31), deleted_at: at(1) }),
        makeItem({ game_id: uuid(4), status: 'installed' }),
      ],
      ME,
    ).family;
    expect(toRescue).toEqual([uuid(3), uuid(2), uuid(4)]);
  });

  it('adds wins, streaks and the evolution of the rating', () => {
    const { competitive } = computeProfileStats(
      [
        played(4, { is_winner: true, elo_after: 1016 }),
        played(1, { is_winner: true, elo_after: 1010 }),
        played(2, { is_winner: true }),
        played(3, { elo_after: 1001 }),
        played(5, { is_winner: true }, { is_coop: true, coop_won: true }),
        played(6, { is_winner: true }, { participants: [makePlayer({ is_winner: true })] }),
      ],
      [
        rating(),
        rating({ game_id: uuid(2), elo: 1100 }),
        rating({ game_id: uuid(3), games_played: 1 }),
        rating({ game_id: uuid(4), games_played: 0 }),
        rating({ profile_id: FRIEND }),
      ],
      [],
      ME,
    );
    expect(competitive).toMatchObject({ gamesPlayed: 4, wins: 3, winPercent: 75, bestStreak: 2, currentStreak: 1 });
    expect(competitive.byGame.map(({ gameId }) => gameId)).toEqual([uuid(2), uuid(1), uuid(3)]);
    expect(competitive.byGame[1]).toEqual({
      gameId: uuid(1),
      elo: 1016,
      gamesPlayed: 3,
      winPercent: 67,
      bestStreak: 2,
      trend: [
        { playedAt: at(1), elo: 1010 },
        { playedAt: at(3), elo: 1001 },
        { playedAt: at(4), elo: 1016 },
      ],
    });
  });

  it('orders the matches of the same moment always in the same way', () => {
    const same = [played(1, { elo_after: 1 }), played(1, { elo_after: 2 })];
    const trend = (sessions: PlaySession[]) =>
      computeProfileStats(sessions, [rating()], [], ME).competitive.byGame[0]?.trend;
    expect(trend([...same].reverse())).toEqual(trend(same));
  });
});

describe('loans', () => {
  it('says what each side can do', () => {
    expect(nextBorrowSteps({ status: 'requested', is_lender: true })).toEqual(['approved', 'rejected']);
    expect(nextBorrowSteps({ status: 'requested', is_lender: false })).toEqual(['cancelled']);
    expect(nextBorrowSteps({ status: 'approved', is_lender: true })).toEqual(['handed_over', 'cancelled']);
    expect(nextBorrowSteps({ status: 'handed_over', is_lender: true })).toEqual(['returned']);
    expect(nextBorrowSteps({ status: 'handed_over', is_lender: false })).toEqual([]);
    expect(nextBorrowSteps({ status: 'returned', is_lender: true })).toEqual([]);
  });
  it('tells the open ones apart', () => {
    expect((['requested', 'approved', 'handed_over'] as const).every((status) => isOpenBorrow({ status }))).toBe(true);
    expect((['rejected', 'returned', 'cancelled'] as const).some((status) => isOpenBorrow({ status }))).toBe(false);
  });
  it('knows what can be lent', () => {
    expect(isLendable(makeItem())).toBe(true);
    expect(isLendable(makeItem({ deleted_at: at(1) }))).toBe(false);
    expect(isLendable(makeItem({ status: 'lent_out' }))).toBe(false);
    expect(isLendable(makeItem({ status: 'subscription' }))).toBe(false);
  });
  it('counts calendar days', () => {
    expect(daysUntilDue('2026-12-25', '2026-12-22')).toBe(3);
    expect(daysUntilDue('2026-12-22', '2026-12-22')).toBe(0);
    expect(daysUntilDue('2026-12-20', '2026-12-22')).toBe(-2);
  });
});

describe('notifications', () => {
  it('gives every kind a preference', () => {
    expect(Object.keys(PUSH_CATEGORY_OF).sort()).toEqual([...NOTIFICATION_KINDS].sort());
    expect(new Set(Object.values(PUSH_CATEGORY_OF))).toEqual(new Set(PUSH_CATEGORIES));
  });
});
