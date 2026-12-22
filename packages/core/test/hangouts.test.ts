import { describe, expect, it } from 'vitest';
import { drawNames } from '../src/hangouts/draw.ts';
import {
  computeBalances,
  expenseSchema,
  formatEuros,
  parseEuros,
  personKey,
  simplifyDebts,
  splitEqually,
  type Expense,
} from '../src/hangouts/expenses.ts';
import { countPoll, hangoutsSchema, pollSchema, toggleVote, type Poll } from '../src/hangouts/plans.ts';
import {
  bracketSchema,
  championOf,
  createKnockout,
  createLeague,
  KNOCKOUT_MAX,
  LEAGUE_MAX,
  rankLeague,
  recordResult,
  type Bracket,
} from '../src/hangouts/tournament.ts';
import { randomInt } from '../src/random.ts';
import { uuid } from './fixtures.ts';
import { seeded } from './random.ts';

const NOW = '2026-12-22T19:00:00+00:00';
const guest = (name: string) => ({ profile_id: null, name });
const names = (count: number) => Array.from({ length: count }, (_, index) => guest(`P${index + 1}`));

const makeExpense = (paidBy: string, shares: Record<string, number>, changes: Partial<Expense> = {}): Expense => ({
  id: uuid(1),
  title: 'Pizzas',
  category: 'hangout',
  kind: 'expense',
  amount_cents: Object.values(shares).reduce((sum, cents) => sum + cents, 0),
  paid_by: guest(paidBy),
  split: 'custom',
  shares: Object.entries(shares).map(([name, amount_cents]) => ({ ...guest(name), amount_cents, settled_at: null })),
  spent_at: NOW,
  ...changes,
});

describe('money', () => {
  it('splits without losing a cent', () => {
    expect(splitEqually(1000, 3)).toEqual([334, 333, 333]);
    for (let cents = 1; cents < 60; cents += 1) {
      const parts = splitEqually(cents, 7);
      expect(parts.reduce((sum, part) => sum + part, 0)).toBe(cents);
      expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1);
    }
  });

  it('reads amounts as people write them', () => {
    const cases: [string, number | null][] = [
      ['12', 1200], ['12,5', 1250], ['12.50 €', 1250], ['1.234,56', 123_456], ['1.234', 123_400],
      ['0,29', 29], ['100000', 10_000_000], ['100000,01', null], ['', null], ['-3', null],
      ['1,234', null], ['abc', null], ['1e3', null],
    ];
    for (const [text, cents] of cases) expect(parseEuros(text), text).toBe(cents);
    expect([5, 123_456, -70_000].map(formatEuros)).toEqual(['0,05 €', '1.234,56 €', '-700,00 €']);
  });

  it('refuses expenses that do not add up or repeat someone', () => {
    const expense = makeExpense('Ana', { Ana: 500, Leo: 500 });
    expect(expenseSchema.safeParse(expense).success).toBe(true);
    expect(expenseSchema.safeParse({ ...expense, amount_cents: 999 }).success).toBe(false);
    expect(expenseSchema.safeParse(makeExpense('Ana', { Leo: 500, 'leo ': 500 })).success).toBe(false);
    expect(personKey({ profile_id: uuid(2), name: 'Ana' })).toBe(uuid(2));
  });

  it('pays with the fewest transfers', () => {
    // Ana paid for everyone and Leo paid Eva's share.
    const expenses = [
      makeExpense('Ana', { Ana: 1000, Leo: 1000, Eva: 1000 }),
      makeExpense('Leo', { Eva: 1000 }),
    ];
    expect(simplifyDebts(expenses)).toEqual([{ from: guest('Eva'), to: guest('Ana'), cents: 2000 }]);
    expect(simplifyDebts([])).toEqual([]);
    expect(computeBalances(expenses).map(({ cents }) => cents)).toEqual([2000, 0, -2000]);
  });

  it('pairs debts that cancel out exactly', () => {
    const transfers = simplifyDebts([
      makeExpense('Ana', { Leo: 700 }),
      makeExpense('Eva', { Tom: 500 }),
      makeExpense('Sol', { Max: 500 }),
    ]);
    expect(transfers).toHaveLength(3);
    expect(transfers.map(({ cents }) => cents)).toEqual([700, 500, 500]);
  });

  it('forgets what is settled, and a payment is one more debt the other way', () => {
    const expense = makeExpense('Ana', { Leo: 700, Eva: 300 });
    const settled = {
      ...expense,
      shares: expense.shares.map((share) => (share.name === 'Leo' ? { ...share, settled_at: NOW } : share)),
    };
    expect(simplifyDebts([settled])).toEqual([{ from: guest('Eva'), to: guest('Ana'), cents: 300 }]);
    expect(simplifyDebts([expense, makeExpense('Leo', { Ana: 700 }, { kind: 'payment' })])).toHaveLength(1);
  });

  it('leaves everyone at zero whatever happened', () => {
    const random = seeded(9);
    for (let time = 0; time < 100; time += 1) {
      const people = names(2 + randomInt(random, 12)).map(({ name }) => name);
      const expenses = Array.from({ length: 12 }, () => {
        const shares = splitEqually(1 + randomInt(random, 90_000), people.length);
        return makeExpense(
          people[randomInt(random, people.length)] ?? '',
          Object.fromEntries(people.map((name, index) => [name, shares[index] ?? 0])),
        );
      });
      const left = new Map(computeBalances(expenses).map(({ person, cents }) => [person.name, cents]));
      const transfers = simplifyDebts(expenses);
      expect(transfers.length).toBeLessThan(people.length);
      for (const { from, to, cents } of transfers) {
        expect(cents).toBeGreaterThan(0);
        left.set(from.name, (left.get(from.name) ?? 0) + cents);
        left.set(to.name, (left.get(to.name) ?? 0) - cents);
      }
      expect([...left.values()].every((cents) => cents === 0)).toBe(true);
    }
  });
});

describe('knockout', () => {
  /** The first one of each pair always wins. */
  const playAll = (bracket: Bracket): Bracket =>
    bracket.matches.reduce((state, { id }) => recordResult(state, id, 2, 1), bracket);

  it.each(Array.from({ length: 31 }, (_, index) => index + 2))('works with %i people', (count) => {
    const bracket = createKnockout(names(count)) as Bracket;
    expect(bracketSchema.safeParse(bracket).success).toBe(true);
    const size = 2 ** Math.ceil(Math.log2(count));
    const first = bracket.matches.filter(({ round }) => round === 1);
    expect(first).toHaveLength(size / 2);
    // Never a match with nobody, and everyone is somewhere.
    expect(first.every(({ home, away }) => home !== null || away !== null)).toBe(true);
    expect(new Set(first.flatMap(({ home, away }) => [home, away]).filter(Boolean)).size).toBe(count);
    expect(championOf(bracket)).toBeNull();
    const played = playAll(bracket);
    expect(championOf(played)).not.toBeNull();
    // One person leaves in each real match.
    expect(played.matches.filter(({ home_score }) => home_score !== null)).toHaveLength(count - 1);
  });

  it('refuses one person or too many', () => {
    expect(createKnockout(names(1))).toBeNull();
    expect(createKnockout(names(KNOCKOUT_MAX + 1))).toBeNull();
  });

  it('needs a winner on ties and erases what no longer holds', () => {
    let bracket = createKnockout(names(4)) as Bracket;
    const [semi] = bracket.matches;
    expect(recordResult(bracket, 'r1m1', 1, 1)).toBe(bracket);
    expect(recordResult(bracket, 'r2m1', 1, 0)).toBe(bracket);
    expect(recordResult(bracket, 'nothing', 1, 0)).toBe(bracket);
    bracket = recordResult(bracket, 'r1m1', 1, 1, semi?.away);
    bracket = recordResult(bracket, 'r1m2', 3, 0);
    bracket = recordResult(bracket, 'r2m1', 5, 4);
    expect(championOf(bracket)?.id).toBe(semi?.away);
    // The same result again does not touch the final.
    expect(championOf(recordResult(bracket, 'r1m1', 0, 1))?.id).toBe(semi?.away);
    bracket = recordResult(bracket, 'r1m1', 2, 1);
    expect(bracket.matches.at(-1)).toMatchObject({ home: semi?.home, home_score: null, winner: null });
    bracket = recordResult(bracket, 'r1m1', null, 1);
    expect(bracket.matches[0]).toMatchObject({ home_score: null, away_score: null, winner: null });
    expect(bracket.matches.at(-1)?.home).toBeNull();
  });
});

describe('league', () => {
  it.each(Array.from({ length: 19 }, (_, index) => index + 2))('everybody meets once with %i people', (count) => {
    const bracket = createLeague(names(count)) as Bracket;
    expect(bracketSchema.safeParse(bracket).success).toBe(true);
    const pairs = bracket.matches.map(({ home, away }) => [home, away].sort().join('-'));
    expect(new Set(pairs).size).toBe((count * (count - 1)) / 2);
    expect(pairs).toHaveLength((count * (count - 1)) / 2);
    for (let round = 1; round <= count; round += 1) {
      const busy = bracket.matches.filter((match) => match.round === round).flatMap(({ home, away }) => [home, away]);
      expect(new Set(busy).size).toBe(busy.length);
    }
  });

  it('refuses one person or too many', () => {
    expect(createLeague(names(1))).toBeNull();
    expect(createLeague(names(LEAGUE_MAX + 1))).toBeNull();
  });

  const score = (bracket: Bracket, one: string, two: string, a: number, b: number) => {
    const match = bracket.matches.find((m) => [m.home, m.away].includes(one) && [m.home, m.away].includes(two));
    return match?.home === one
      ? recordResult(bracket, match.id, a, b)
      : recordResult(bracket, match?.id ?? '', b, a);
  };

  it('ranks by points, difference, scored and the match between both', () => {
    let bracket = createLeague(names(4)) as Bracket;
    bracket = score(bracket, 'p1', 'p2', 1, 1);
    expect(rankLeague(bracket)[0]).toMatchObject({ played: 1, drawn: 1, points: 1 });
    expect(championOf(bracket)).toBeNull();
    bracket = score(bracket, 'p1', 'p2', 0, 1);
    bracket = score(bracket, 'p1', 'p3', 2, 0);
    bracket = score(bracket, 'p1', 'p4', 0, 1);
    bracket = score(bracket, 'p2', 'p3', 0, 1);
    bracket = score(bracket, 'p2', 'p4', 0, 0);
    bracket = score(bracket, 'p3', 'p4', 0, 0);
    expect(rankLeague(bracket).map(({ player, points }) => [player.id, points])).toEqual([
      ['p4', 5], ['p2', 4], ['p3', 4], ['p1', 3],
    ]);
    expect(championOf(bracket)?.name).toBe('P4');
  });

  it('lets the match between both decide the last tie', () => {
    let bracket = createLeague(names(3)) as Bracket;
    bracket = score(bracket, 'p2', 'p1', 1, 0);
    bracket = score(bracket, 'p1', 'p3', 1, 0);
    // Same points, difference and goals: p2 beat p1.
    bracket = { ...bracket, matches: bracket.matches.map((m) => ({ ...m })) };
    bracket = score(bracket, 'p3', 'p2', 1, 0);
    expect(rankLeague(bracket).map(({ points }) => points)).toEqual([3, 3, 3]);
    let duel = createLeague(names(4)) as Bracket;
    for (const [a, b, x, y] of [
      ['p2', 'p1', 1, 0], ['p1', 'p3', 1, 0], ['p1', 'p4', 1, 1],
      ['p2', 'p3', 0, 1], ['p2', 'p4', 1, 1], ['p3', 'p4', 0, 5],
    ] as const) duel = score(duel, a, b, x, y);
    expect(rankLeague(duel).map(({ player }) => player.id)).toEqual(['p4', 'p2', 'p1', 'p3']);
  });

  it('ignores a match of someone who is not on the list', () => {
    const bracket = createLeague(names(2)) as Bracket;
    const broken = { ...bracket, players: bracket.players.slice(0, 1) };
    expect(rankLeague(recordResult(broken, 'r1m1', 1, 0))[0]?.points).toBe(3);
    const [match] = recordResult(bracket, 'r1m1', 1, 0).matches;
    expect(rankLeague({ ...bracket, matches: match ? [{ ...match, away: null }] : [] })[1]?.played).toBe(0);
  });
});

describe('plans', () => {
  const poll: Poll = {
    id: uuid(1),
    question: '¿Qué cenamos?',
    topic: 'food',
    options: [{ id: 'o1', text: 'Pizza' }, { id: 'o2', text: 'Sushi' }, { id: 'o3', text: 'Nada' }],
    is_multiple: true,
    closed_at: null,
    votes: [
      { voter: guest('Ana'), option_ids: ['o1', 'o2'] },
      { voter: guest('Leo'), option_ids: ['o2', 'o1'] },
    ],
  };

  it('counts votes and says who wins, also on ties', () => {
    expect(countPoll(poll).map(({ count, isWinner, names: who }) => [count, isWinner, who.length])).toEqual([
      [2, true, 2], [2, true, 2], [0, false, 0],
    ]);
    expect(countPoll({ ...poll, votes: [] }).some(({ isWinner }) => isWinner)).toBe(false);
    expect(pollSchema.safeParse(poll).success).toBe(true);
    const repeated = [{ id: 'o1', text: 'a' }, { id: 'o1', text: 'b' }];
    expect(pollSchema.safeParse({ ...poll, options: repeated }).success).toBe(false);
  });

  it('changes the vote as each poll allows', () => {
    expect(toggleVote(['o1'], 'o2', false)).toEqual(['o2']);
    expect(toggleVote(['o1'], 'o2', true)).toEqual(['o1', 'o2']);
    expect(toggleVote(['o1', 'o2'], 'o1', true)).toEqual(['o2']);
  });

  it('reads what the server sends', () => {
    const meta = { created_by: null, can_manage: true, created_at: NOW, updated_at: NOW };
    const list = { ...meta, id: uuid(3), title: 'Cena', items: [] };
    const answer = { expenses: [], tournaments: [], polls: [{ ...poll, ...meta }], lists: [list] };
    expect(hangoutsSchema.parse(answer).polls[0]).toMatchObject({ can_manage: true, topic: 'food' });
  });

  it('draws names with and without repeating', () => {
    const random = seeded(2);
    expect(new Set(drawNames(['a', 'b', 'c'], 3, false, random)).size).toBe(3);
    expect(drawNames(['a', 'b'], 9, false, random)).toHaveLength(2);
    expect(drawNames(['a', 'b'], 9, true, random)).toHaveLength(9);
    expect(drawNames([], 3, true, random)).toEqual([]);
    expect(drawNames(['a'], 0, true, random)).toEqual([]);
  });
});
