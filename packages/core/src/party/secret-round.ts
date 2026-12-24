import * as z from 'zod/mini';
import { pickOne, shuffle, type Random } from '../random.ts';
import { SEATS_MAX, seatSchema, type Seat } from '../table/seats.ts';
import { countdownSchema, createCountdown, runCountdown, stopCountdown } from './countdown.ts';
import type { Secret } from './secrets.ts';
import type { PackCard } from './types.ts';

const idSchema = z.string().check(z.minLength(1), z.maxLength(40));

/**
 * Impostor and Spy: everyone looks at their card, they talk, they vote. Nothing here says who
 * hides something, so the same state works with one phone and travels between several.
 */
export const secretRoundSchema = z.object({
  players: z.array(seatSchema).check(z.minLength(3), z.maxLength(SEATS_MAX)),
  phase: z.enum(['cards', 'talk', 'vote', 'result']),
  seen: z.array(idSchema).check(z.maxLength(SEATS_MAX)),
  starterId: idSchema,
  timer: countdownSchema,
  /** Who each person accuses. */
  votes: z.record(idSchema, idSchema),
  /** Null when nobody was accused more than the rest. */
  accusedId: z.nullable(idSchema),
  /** Whether whoever was hiding guessed the word or the place. Null when they did not try. */
  guessedRight: z.nullable(z.boolean()),
});
export type SecretRound = z.infer<typeof secretRoundSchema>;
export type SecretRoundAction =
  | { type: 'seen'; playerId: string; now: number }
  | { type: 'open_vote'; now: number }
  | { type: 'vote'; playerId: string; targetId: string }
  | { type: 'guess'; isRight: boolean };

export interface SecretDeal {
  secrets: Record<string, Secret>;
  culpritIds: string[];
}

/** Two impostors need at least six people, or they would always win. */
export const maxImpostors = (players: number): number => (players >= 6 ? 2 : 1);

export function dealImpostor(
  players: readonly Seat[],
  card: PackCard,
  options: { impostors: number; showsHint: boolean },
  random: Random,
): SecretDeal {
  const count = Math.min(options.impostors, maxImpostors(players.length));
  const culpritIds = shuffle(players, random).slice(0, count).map(({ id }) => id);
  const secrets = Object.fromEntries(
    players.map(({ id }): [string, Secret] => [
      id,
      culpritIds.includes(id)
        ? { game: 'impostor', role: 'impostor', hint: (options.showsHint && card.hint) || null }
        : { game: 'impostor', role: 'crew', word: card.text },
    ]),
  );
  return { secrets, culpritIds };
}

/** Roles repeat when there are more people than roles in that place. */
export function dealSpy(players: readonly Seat[], card: PackCard, random: Random): SecretDeal {
  const [spy, ...guests] = shuffle(players, random);
  const roles = shuffle(card.list ?? [], random);
  const secrets: Record<string, Secret> = {};
  guests.forEach(({ id }, index) => {
    const job = roles[index % Math.max(1, roles.length)] ?? null;
    secrets[id] = { game: 'espia', role: 'guest', place: card.text, job };
  });
  const culpritIds = spy ? [spy.id] : [];
  for (const id of culpritIds) secrets[id] = { game: 'espia', role: 'spy' };
  return { secrets, culpritIds };
}

export const createSecretRound = (
  players: readonly Seat[],
  minutes: number,
  random: Random,
): SecretRound => ({
  players: [...players],
  phase: 'cards',
  seen: [],
  starterId: pickOne(players, random)?.id ?? '',
  timer: createCountdown(minutes * 60),
  votes: {},
  accusedId: null,
  guessedRight: null,
});

/** With one phone, whose turn it is to look at their card or to vote. */
export function nextToAct({ players, phase, seen, votes }: SecretRound): Seat | null {
  // The phase ends with the last one, so in both there is always someone left.
  const next = players.find(({ id }) =>
    phase === 'cards' ? !seen.includes(id) : phase === 'vote' && votes[id] === undefined,
  );
  return next ?? null;
}

/** Whoever has the most votes, unless there is a tie. O(votes). */
export function mostVoted(votes: Readonly<Record<string, string>>): string | null {
  const counts = new Map<string, number>();
  for (const id of Object.values(votes)) counts.set(id, (counts.get(id) ?? 0) + 1);
  const [first, second] = [...counts].sort((a, b) => b[1] - a[1]);
  return first && first[1] !== second?.[1] ? first[0] : null;
}

export function playSecretRound(state: SecretRound, action: SecretRoundAction): SecretRound {
  const isPlaying = (id: string) => state.players.some((player) => player.id === id);
  switch (action.type) {
    case 'seen': {
      if (state.phase !== 'cards' || !isPlaying(action.playerId)) return state;
      const seen = [...new Set([...state.seen, action.playerId])];
      if (seen.length < state.players.length) return { ...state, seen };
      return { ...state, seen, phase: 'talk', timer: runCountdown(state.timer, action.now) };
    }
    case 'open_vote':
      if (state.phase !== 'talk') return state;
      return { ...state, phase: 'vote', timer: stopCountdown(state.timer, action.now) };
    case 'vote': {
      const { playerId, targetId } = action;
      if (state.phase !== 'vote' || playerId === targetId) return state;
      if (!isPlaying(playerId) || !isPlaying(targetId)) return state;
      const votes = { ...state.votes, [playerId]: targetId };
      if (Object.keys(votes).length < state.players.length) return { ...state, votes };
      return { ...state, votes, phase: 'result', accusedId: mostVoted(votes) };
    }
    case 'guess':
      if (state.phase === 'cards' || state.guessedRight !== null) return state;
      return { ...state, phase: 'result', guessedRight: action.isRight };
  }
}

/** A right guess wins even after being caught; a wrong one loses. Otherwise, the vote decides. */
export function judgeSecretRound(
  { guessedRight, accusedId }: SecretRound,
  culpritIds: readonly string[],
): 'crew' | 'culprits' {
  if (guessedRight !== null) return guessedRight ? 'culprits' : 'crew';
  return accusedId !== null && culpritIds.includes(accusedId) ? 'crew' : 'culprits';
}
