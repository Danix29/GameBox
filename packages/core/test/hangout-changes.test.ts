import { describe, expect, it } from 'vitest';
import {
  applyHangoutChange,
  compactChanges,
  EMPTY_HANGOUTS,
  type HangoutChange,
} from '../src/hangouts/changes.ts';
import type { Expense } from '../src/hangouts/expenses.ts';
import { hangoutsSchema, type Hangouts } from '../src/hangouts/plans.ts';
import { createLeague, recordResult, type Bracket } from '../src/hangouts/tournament.ts';

const NOW = '2026-12-22T20:00:00.000Z';
const LATER = '2026-12-23T20:00:00.000Z';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ana = { profile_id: id(1), name: 'Ana' };
const vecino = { profile_id: null, name: 'Vecino' };
const run = (changes: HangoutChange[], start: Hangouts = EMPTY_HANGOUTS, me = ana, now = NOW) =>
  changes.reduce((state, change) => applyHangoutChange(state, change, { me, now }), start);

const expense: Expense = {
  id: id(10), title: 'Pizza', category: 'hangout', kind: 'expense', amount_cents: 1000, paid_by: ana, split: 'equal',
  shares: [{ ...ana, amount_cents: 500, settled_at: null }, { ...vecino, amount_cents: 500, settled_at: null }], spent_at: NOW,
};
const poll = { id: id(20), question: '¿Cuándo?', topic: 'date' as const, options: [{ id: 'o1', text: 'Viernes' }, { id: 'o2', text: 'Sábado' }], is_multiple: false };
const bracket = createLeague([ana, vecino]) as Bracket;
const tournament = { id: id(30), title: 'Liga', bracket };

describe('changes of a hangout', () => {
  it('builds everything that the server would return', () => {
    const state = run([
      { type: 'expense', data: expense },
      { type: 'tournament', data: tournament, base: null },
      { type: 'poll', data: poll },
      { type: 'list', data: { id: id(40), title: 'Cena' } },
      { type: 'item', list_id: id(40), data: { id: id(41), text: 'Pan' } },
      { type: 'item', list_id: id(40), data: { id: id(42), text: 'Hielo' } },
    ]);
    expect(hangoutsSchema.parse(state)).toEqual(state);
    expect(state.expenses[0]).toMatchObject({ created_by: ana.profile_id, can_manage: true, created_at: NOW });
    expect(state.lists[0]?.items.map(({ text }) => text)).toEqual(['Pan', 'Hielo']);
  });

  it('edits what exists and leaves the rest alone', () => {
    const start = run([
      { type: 'expense', data: expense },
      { type: 'expense', data: { ...expense, id: id(11), title: 'Cine' } },
      { type: 'tournament', data: tournament, base: null },
      { type: 'poll', data: poll },
      { type: 'list', data: { id: id(40), title: 'Cena' } },
    ]);
    const played = recordResult(bracket, 'r1m1', 2, 0);
    const state = run([
      { type: 'expense', data: { ...expense, title: 'Pizzas' } },
      { type: 'settle', id: expense.id, person: { profile_id: null, name: 'VECINO' }, is_settled: true },
      { type: 'tournament', data: { ...tournament, title: 'Otro', bracket: played }, base: NOW },
      // Sent twice they are still the same ones.
      { type: 'poll', data: { ...poll, question: 'Otra' } },
      { type: 'list', data: { id: id(40), title: 'Otra' } },
    ], start, ana, LATER);
    expect(state.expenses.map(({ title }) => title)).toEqual(['Cine', 'Pizzas']);
    expect(state.expenses[1]).toMatchObject({ created_at: NOW, shares: [{ settled_at: null }, { settled_at: LATER }] });
    expect(state.expenses[0]).toBe(start.expenses[0]);
    expect(state.tournaments[0]).toMatchObject({ title: 'Liga', bracket: played });
    expect([state.polls[0]?.question, state.lists[0]?.title]).toEqual(['¿Cuándo?', 'Cena']);

    const again = run([{ type: 'settle', id: expense.id, person: vecino, is_settled: true }], state, ana, NOW);
    expect(again.expenses[1]?.shares[1]?.settled_at).toBe(LATER);
    const open = run([{ type: 'settle', id: expense.id, person: vecino, is_settled: false }], again);
    expect(open.expenses[1]?.shares[1]?.settled_at).toBeNull();
  });

  it('keeps one vote for each person', () => {
    const start = run([{ type: 'poll', data: poll }, { type: 'vote', id: poll.id, option_ids: ['o1'] }]);
    const both = run([{ type: 'vote', id: poll.id, option_ids: ['o2'] }], start, vecino as never);
    expect(both.polls[0]?.votes).toHaveLength(2);
    const changed = run([{ type: 'vote', id: poll.id, option_ids: ['o2'] }], both);
    expect(changed.polls[0]?.votes.map(({ voter, option_ids }) => [voter.name, ...option_ids])).toEqual([['Vecino', 'o2'], ['Ana', 'o2']]);
    expect(run([{ type: 'vote', id: poll.id, option_ids: [] }], changed).polls[0]?.votes).toHaveLength(1);
    const closed = run([{ type: 'close_poll', id: poll.id, is_closed: true }], changed);
    expect(closed.polls[0]?.closed_at).toBe(NOW);
    expect(run([{ type: 'close_poll', id: poll.id, is_closed: false }], closed).polls[0]?.closed_at).toBeNull();
  });

  it('assigns, completes and deletes', () => {
    const start = run([
      { type: 'expense', data: expense }, { type: 'tournament', data: tournament, base: null }, { type: 'poll', data: poll },
      { type: 'list', data: { id: id(40), title: 'Cena' } },
      { type: 'item', list_id: id(40), data: { id: id(41), text: 'Pan' } },
      { type: 'assign', id: id(41), is_mine: true }, { type: 'done', id: id(41), is_done: true },
    ]);
    expect(start.lists[0]?.items[0]).toEqual({ id: id(41), text: 'Pan', assigned_to: ana, is_done: true });
    expect(run([{ type: 'assign', id: id(41), is_mine: false }], start).lists[0]?.items[0]?.assigned_to).toBeNull();
    const noItem = run([{ type: 'delete', kind: 'item', id: id(41) }], start);
    expect(noItem.lists[0]?.items).toEqual([]);
    expect(noItem.expenses).toHaveLength(1);
    const empty = run([
      { type: 'delete', kind: 'expense', id: expense.id }, { type: 'delete', kind: 'tournament', id: tournament.id },
      { type: 'delete', kind: 'poll', id: poll.id }, { type: 'delete', kind: 'list', id: id(40) },
    ], start);
    expect(empty).toEqual(EMPTY_HANGOUTS);
  });

  it('sends each tournament once, over the version that its first change saw', () => {
    const played = { ...tournament, bracket: recordResult(bracket, 'r1m1', 1, 0) };
    const vote: HangoutChange = { type: 'vote', id: poll.id, option_ids: ['o1'] };
    const other = { ...tournament, id: id(31) };
    expect(compactChanges([
      { type: 'tournament', data: tournament, base: NOW }, vote,
      { type: 'tournament', data: other, base: null },
      { type: 'tournament', data: played, base: LATER },
    ])).toEqual([vote, { type: 'tournament', data: other, base: null }, { type: 'tournament', data: played, base: NOW }]);
  });
});
