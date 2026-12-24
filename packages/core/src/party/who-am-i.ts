import * as z from 'zod/mini';
import { shuffle, type Random } from '../random.ts';
import { SEATS_MAX, seatSchema, type Seat } from '../table/seats.ts';
import type { Secret } from './secrets.ts';
import type { PackCard } from './types.ts';

const idSchema = z.string().check(z.minLength(1), z.maxLength(40));
export const whoAmISchema = z.object({
  players: z.array(seatSchema).check(z.minLength(2), z.maxLength(SEATS_MAX)),
  /** `look`: the others look at each character. `ask`: questions of yes or no. */
  phase: z.enum(['look', 'ask', 'over']),
  /** Position in `players` of whoever must not look, or asks. */
  turn: z.int().check(z.gte(0), z.lte(SEATS_MAX - 1)),
  /** In the order they guessed who they were. */
  solved: z.array(idSchema).check(z.maxLength(SEATS_MAX)),
});
export type WhoAmI = z.infer<typeof whoAmISchema>;
export type WhoAmIAction = { type: 'seen' } | { type: 'pass' } | { type: 'solve' } | { type: 'finish' };

/** A different character for each person. */
export function dealCharacters(
  players: readonly Seat[],
  cards: readonly PackCard[],
  random: Random,
): Record<string, string> {
  const chosen = shuffle(cards, random);
  return Object.fromEntries(players.map(({ id }, index) => [id, chosen[index]?.text ?? '?']));
}

/** What that person may see: everybody but themselves. */
export const othersOf = (characters: Readonly<Record<string, string>>, playerId: string): Secret => ({
  game: 'quien_soy',
  others: Object.fromEntries(Object.entries(characters).filter(([id]) => id !== playerId)),
});

export const createWhoAmI = (players: readonly Seat[], phase: 'look' | 'ask' = 'look'): WhoAmI => ({
  players: [...players],
  phase,
  turn: 0,
  solved: [],
});

/** The next one who still does not know. */
function nextTurn({ players, turn, solved }: WhoAmI): number {
  for (let step = 1; step <= players.length; step += 1) {
    const index = (turn + step) % players.length;
    if (!solved.includes((players[index] as Seat).id)) return index;
  }
  return turn;
}

export function playWhoAmI(state: WhoAmI, action: WhoAmIAction): WhoAmI {
  if (action.type === 'seen') {
    if (state.phase !== 'look') return state;
    const isLast = state.turn + 1 === state.players.length;
    return isLast ? { ...state, phase: 'ask', turn: 0 } : { ...state, turn: state.turn + 1 };
  }
  if (state.phase !== 'ask') return state;
  if (action.type === 'finish') return { ...state, phase: 'over' };
  if (action.type === 'pass') return { ...state, turn: nextTurn(state) };
  const solver = state.players[state.turn] as Seat;
  const solved = [...state.solved, solver.id];
  const next = { ...state, solved };
  // The last one left has nobody to beat.
  if (solved.length >= state.players.length - 1) return { ...next, phase: 'over' };
  return { ...next, turn: nextTurn(next) };
}
