import * as z from 'zod/mini';
import { SEATS_MAX, seatSchema, type Seat } from '../table/seats.ts';
import { countdownSchema, createCountdown, runCountdown, stopCountdown, timeLeft } from './countdown.ts';

export const CARD_OUTCOMES = ['hit', 'skip', 'foul'] as const;
export type CardOutcome = (typeof CARD_OUTCOMES)[number];
export const TEAMS_MAX = 6;
const TURN_CARDS_MAX = 100;
const POINTS: Readonly<Record<CardOutcome, number>> = { hit: 1, skip: 0, foul: -1 };

/**
 * Taboo, Pictionary and Mime: teams take turns, one person performs against the clock and the
 * rest guess. The words are never here: only whoever performs may see the next one.
 */
export const cardRoundSchema = z.object({
  teams: z.array(
    z.object({
      name: z.string().check(z.minLength(1), z.maxLength(40)),
      players: z.array(seatSchema).check(z.minLength(1), z.maxLength(SEATS_MAX)),
      score: z.int(),
    }),
  ).check(z.minLength(2), z.maxLength(TEAMS_MAX)),
  phase: z.enum(['ready', 'playing', 'summary', 'over']),
  turn: z.int().check(z.gte(0)),
  /** How many times each team plays. */
  rounds: z.int().check(z.gte(1), z.lte(20)),
  /** Null when skipping is free. */
  maxSkips: z.nullable(z.int().check(z.gte(0), z.lte(20))),
  timer: countdownSchema,
  /** Cards of this turn. They only count when it is over, so mistakes can be put right. */
  results: z.array(z.object({ text: z.string().check(z.maxLength(160)), outcome: z.enum(CARD_OUTCOMES) })).check(z.maxLength(TURN_CARDS_MAX)),
});
export type CardRound = z.infer<typeof cardRoundSchema>;
export type CardRoundAction =
  | { type: 'start'; now: number }
  | { type: 'mark'; text: string; outcome: CardOutcome; now: number }
  | { type: 'stop'; now: number }
  | { type: 'correct'; index: number }
  | { type: 'next' };

export interface CardRoundOptions {
  seconds: number;
  rounds: number;
  maxSkips: number | null;
}

export const createCardRound = (
  teams: readonly { name: string; players: readonly Seat[] }[],
  { seconds, rounds, maxSkips }: CardRoundOptions,
): CardRound => ({
  teams: teams.map(({ name, players }) => ({ name, players: [...players], score: 0 })),
  phase: 'ready',
  turn: 0,
  rounds,
  maxSkips,
  timer: createCountdown(seconds),
  results: [],
});

export interface Performer {
  teamIndex: number;
  team: CardRound['teams'][number];
  player: Seat;
}

/** Teams alternate, and inside each one everybody performs before anyone repeats. */
export function performerOf({ teams, turn }: Pick<CardRound, 'teams' | 'turn'>): Performer {
  const teamIndex = turn % teams.length;
  // The schema guarantees two teams with somebody in each.
  const team = teams[teamIndex] as CardRound['teams'][number];
  const player = team.players[Math.floor(turn / teams.length) % team.players.length] as Seat;
  return { teamIndex, team, player };
}

export const turnPoints = ({ results }: Pick<CardRound, 'results'>): number =>
  results.reduce((total, { outcome }) => total + POINTS[outcome], 0);

/** Null when there is no limit. */
export const skipsLeft = ({ maxSkips, results }: CardRound): number | null =>
  maxSkips === null ? null : maxSkips - results.filter(({ outcome }) => outcome === 'skip').length;

export function playCardRound(state: CardRound, action: CardRoundAction): CardRound {
  switch (action.type) {
    case 'start':
      if (state.phase !== 'ready') return state;
      return { ...state, phase: 'playing', timer: runCountdown(state.timer, action.now) };
    case 'mark': {
      if (state.phase !== 'playing' || state.results.length >= TURN_CARDS_MAX) return state;
      if (action.outcome === 'skip' && skipsLeft(state) === 0) return state;
      const results = [...state.results, { text: action.text, outcome: action.outcome }];
      // The card on the table when the time ends still counts; there are no more after it.
      const isLate = timeLeft(state.timer, action.now) === 0;
      return isLate ? endTurn({ ...state, results }, action.now) : { ...state, results };
    }
    case 'stop':
      return state.phase === 'playing' ? endTurn(state, action.now) : state;
    case 'correct':
      if (state.phase !== 'summary') return state;
      return {
        ...state,
        results: state.results.map((result, index) =>
          index === action.index ? { ...result, outcome: nextOutcome(result.outcome) } : result,
        ),
      };
    case 'next': {
      if (state.phase !== 'summary') return state;
      const { teamIndex } = performerOf(state);
      const points = turnPoints(state);
      const turn = state.turn + 1;
      const isOver = turn >= state.rounds * state.teams.length;
      return {
        ...state,
        teams: state.teams.map((team, index) =>
          index === teamIndex ? { ...team, score: team.score + points } : team,
        ),
        phase: isOver ? 'over' : 'ready',
        // The last turn stays, so there is always someone to show.
        turn: isOver ? state.turn : turn,
        timer: { ...state.timer, remainingMs: state.timer.totalMs, runningSince: null },
        results: [],
      };
    }
  }
}

const endTurn = (state: CardRound, now: number): CardRound => ({
  ...state,
  phase: 'summary',
  timer: stopCountdown(state.timer, now),
});

const nextOutcome = (outcome: CardOutcome): CardOutcome =>
  CARD_OUTCOMES[(CARD_OUTCOMES.indexOf(outcome) + 1) % CARD_OUTCOMES.length] as CardOutcome;

/** Every team with the best score: more than one is a draw. */
export function winningTeams({ teams }: Pick<CardRound, 'teams'>): CardRound['teams'] {
  const best = Math.max(...teams.map(({ score }) => score));
  return teams.filter(({ score }) => score === best);
}
