import type { Expense, PersonRef } from './expenses.ts';
import { personKey } from './expenses.ts';
import type { BringItem, Hangouts, Poll } from './plans.ts';
import type { Tournament } from './tournament.ts';

export type HangoutKind = 'expense' | 'tournament' | 'poll' | 'list' | 'item';

/** What push_hangout_changes() understands. */
export type HangoutChange =
  | { type: 'expense'; data: Expense }
  | { type: 'settle'; id: string; person: PersonRef; is_settled: boolean }
  /** `base`: the version it was written over, to notice what someone else wrote meanwhile. */
  | { type: 'tournament'; data: Tournament; base: string | null }
  | { type: 'poll'; data: Omit<Poll, 'votes' | 'closed_at'> }
  | { type: 'vote'; id: string; option_ids: string[] }
  | { type: 'close_poll'; id: string; is_closed: boolean }
  | { type: 'list'; data: { id: string; title: string } }
  | { type: 'item'; list_id: string; data: { id: string; text: string } }
  | { type: 'assign'; id: string; is_mine: boolean }
  | { type: 'done'; id: string; is_done: boolean }
  | { type: 'delete'; kind: HangoutKind; id: string };

export const EMPTY_HANGOUTS: Hangouts = { expenses: [], tournaments: [], polls: [], lists: [] };

type Meta = Pick<Hangouts['lists'][number], 'created_by' | 'can_manage' | 'created_at' | 'updated_at'>;

const upsert = <T extends { id: string }>(rows: readonly T[], id: string, make: (known?: T) => T): T[] =>
  rows.some((row) => row.id === id)
    ? rows.map((row) => (row.id === id ? make(row) : row))
    : [make(), ...rows];
const patch = <T extends { id: string }>(rows: readonly T[], id: string, change: (row: T) => T): T[] =>
  rows.map((row) => (row.id === id ? change(row) : row));
const without = <T extends { id: string }>(rows: readonly T[], id: string): T[] =>
  rows.filter((row) => row.id !== id);
const patchItem = (state: Hangouts, id: string, change: (item: BringItem) => BringItem): Hangouts => ({
  ...state,
  lists: state.lists.map((list) => ({ ...list, items: patch(list.items, id, change) })),
});

/** Shows a change at once, before the server says anything. The server has the last word. */
export function applyHangoutChange(
  state: Hangouts,
  change: HangoutChange,
  { me, now }: { me: PersonRef; now: string },
): Hangouts {
  const mine: Meta = { created_by: me.profile_id, can_manage: true, created_at: now, updated_at: now };
  switch (change.type) {
    case 'expense':
      return { ...state, expenses: upsert(state.expenses, change.data.id, (row = { ...mine, ...change.data }) => ({ ...row, ...change.data })) };
    case 'settle':
      return {
        ...state,
        expenses: patch(state.expenses, change.id, (expense) => ({
          ...expense,
          shares: expense.shares.map((share) =>
            personKey(share) === personKey(change.person)
              ? { ...share, settled_at: change.is_settled ? (share.settled_at ?? now) : null }
              : share,
          ),
        })),
      };
    case 'tournament':
      return { ...state, tournaments: upsert(state.tournaments, change.data.id, (row = { ...mine, ...change.data }) => ({ ...row, bracket: change.data.bracket })) };
    case 'poll':
      return { ...state, polls: upsert(state.polls, change.data.id, (row = { ...mine, ...change.data, closed_at: null, votes: [] }) => row) };
    case 'vote':
      return {
        ...state,
        polls: patch(state.polls, change.id, (poll) => {
          const others = poll.votes.filter(({ voter }) => personKey(voter) !== personKey(me));
          const vote = { voter: me, option_ids: change.option_ids };
          return { ...poll, votes: change.option_ids.length > 0 ? [...others, vote] : others };
        }),
      };
    case 'close_poll':
      return { ...state, polls: patch(state.polls, change.id, (poll) => ({ ...poll, closed_at: change.is_closed ? now : null })) };
    case 'list':
      return { ...state, lists: upsert(state.lists, change.data.id, (row = { ...mine, ...change.data, items: [] }) => row) };
    case 'item': {
      const item = { ...change.data, assigned_to: null, is_done: false };
      return {
        ...state,
        lists: patch(state.lists, change.list_id, (list) => ({ ...list, items: [...without(list.items, item.id), item] })),
      };
    }
    case 'assign':
      return patchItem(state, change.id, (item) => ({ ...item, assigned_to: change.is_mine ? me : null }));
    case 'done':
      return patchItem(state, change.id, (item) => ({ ...item, is_done: change.is_done }));
    case 'delete':
      return {
        expenses: change.kind === 'expense' ? without(state.expenses, change.id) : state.expenses,
        tournaments: change.kind === 'tournament' ? without(state.tournaments, change.id) : state.tournaments,
        polls: change.kind === 'poll' ? without(state.polls, change.id) : state.polls,
        lists:
          change.kind === 'list'
            ? without(state.lists, change.id)
            : state.lists.map((list) =>
                change.kind === 'item' ? { ...list, items: without(list.items, change.id) } : list,
              ),
      };
  }
}

/**
 * A tournament travels whole, so of several results in a row only the last version is worth
 * sending, written over the version that the first one saw. The rest keeps its order. O(n).
 */
export function compactChanges(changes: readonly HangoutChange[]): HangoutChange[] {
  const last = new Map<string, number>();
  const firstBase = new Map<string, string | null>();
  changes.forEach((change, index) => {
    if (change.type !== 'tournament') return;
    last.set(change.data.id, index);
    if (!firstBase.has(change.data.id)) firstBase.set(change.data.id, change.base);
  });
  return changes.flatMap((change, index): HangoutChange[] => {
    if (change.type !== 'tournament') return [change];
    const base = firstBase.get(change.data.id) ?? null;
    return last.get(change.data.id) === index ? [{ ...change, base }] : [];
  });
}
