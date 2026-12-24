import * as z from 'zod/mini';
import {
  matchThresholdSchema,
  tinderVoteKindSchema,
  vetoesPerPlayerSchema,
  type TinderVoteKind,
} from './tinder-types.ts';
import { evaluateGameVotes, rankTopCandidates, type RankedGame } from './tinder-votes.ts';

/** One phone that goes from hand to hand. Cards come in rounds, so nobody waits for the whole deck. */
export const passAndPlayStateSchema = z.object({
  players: z.array(z.object({ id: z.string().check(z.minLength(1)), name: z.string().check(z.minLength(1)) })).check(z.minLength(1)),
  settings: z.object({
    thresholdPct: matchThresholdSchema,
    vetoesPerPlayer: vetoesPerPlayerSchema,
    /** `instant` ends with the vote that makes a match; `round_end`, when everyone has voted. */
    matchTiming: z.enum(['instant', 'round_end']),
    roundSize: z.int().check(z.gte(1)),
  }),
  deckIds: z.array(z.string()),
  /** Votes by player, then by game. */
  votes: z.record(z.string(), z.record(z.string(), tinderVoteKindSchema)),
  /** `handoff` hides the cards until the next player has the phone. */
  phase: z.enum(['handoff', 'swiping', 'tiebreak', 'finished']),
  /** Position of whoever has, or is about to get, the phone. */
  turn: z.int().check(z.gte(0)),
  round: z.int().check(z.gte(0)),
  /** The last vote of this turn, the only one that can be taken back. */
  lastVotedId: z.nullable(z.string()),
  winnerId: z.nullable(z.string()),
});

export type PassAndPlayState = z.infer<typeof passAndPlayStateSchema>;
export type PassAndPlayPlayer = PassAndPlayState['players'][number];
export type PassAndPlaySettings = PassAndPlayState['settings'];

export type PassAndPlayAction =
  | { type: 'start_turn' }
  | { type: 'vote'; vote: TinderVoteKind }
  | { type: 'undo' }
  /** Enough cards: straight to the tiebreak. */
  | { type: 'stop' }
  /** More cards after loosening the filters. */
  | { type: 'relax'; deckIds: readonly string[] }
  | { type: 'choose'; gameId: string };

const votesFor = (state: PassAndPlayState, gameId: string) =>
  state.players.flatMap(({ id }) => {
    const vote = state.votes[id]?.[gameId];
    return vote ? [{ vote }] : [];
  });

const evaluate = (state: PassAndPlayState, gameId: string) =>
  evaluateGameVotes(votesFor(state, gameId), state.players.length, state.settings.thresholdPct);

export const isPassAndPlayMatch = (state: PassAndPlayState, gameId: string): boolean =>
  evaluate(state, gameId).isMatched;

const isVetoed = (state: PassAndPlayState, gameId: string) =>
  state.players.some(({ id }) => state.votes[id]?.[gameId] === 'veto');

const roundCards = ({ deckIds, round, settings }: PassAndPlayState) =>
  deckIds.slice(round * settings.roundSize, (round + 1) * settings.roundSize);

/** What this player still has to vote in this round. A vetoed card is out for everyone. */
const pendingCards = (state: PassAndPlayState, player: PassAndPlayPlayer) =>
  roundCards(state).filter(
    (gameId) => state.votes[player.id]?.[gameId] === undefined && !isVetoed(state, gameId),
  );

export const currentPlayer = (state: PassAndPlayState): PassAndPlayPlayer | null =>
  state.players[state.turn] ?? null;

/** Cards left for whoever has the phone, the first one on top. */
export function remainingCards(state: PassAndPlayState): string[] {
  const player = currentPlayer(state);
  return player ? pendingCards(state, player) : [];
}

/** Counted in the whole game: a new round does not give vetoes back. */
export function vetoesLeft(state: PassAndPlayState): number {
  const votes = Object.values(state.votes[currentPlayer(state)?.id ?? ''] ?? {});
  return state.settings.vetoesPerPlayer - votes.filter((vote) => vote === 'veto').length;
}

/** Best games so far, never a vetoed one. */
export const rankPassAndPlay = (state: PassAndPlayState, limit?: number): RankedGame[] =>
  rankTopCandidates(
    state.deckIds,
    new Map(state.deckIds.map((gameId) => [gameId, evaluate(state, gameId)])),
    limit,
  );

const finish = (state: PassAndPlayState, winnerId: string): PassAndPlayState => ({
  ...state,
  phase: 'finished',
  winnerId,
  lastVotedId: null,
});

/** Earlier rounds had no match, or the game would be over. */
function matchOfRound(state: PassAndPlayState): string | undefined {
  const matched = roundCards(state).filter((gameId) => isPassAndPlayMatch(state, gameId));
  return rankPassAndPlay({ ...state, deckIds: matched }, 1)[0]?.gameId;
}

/** Hands the phone to whoever has cards left. When nobody does, closes rounds until one has. */
function advance(state: PassAndPlayState): PassAndPlayState {
  const player = currentPlayer(state);
  if (state.phase === 'swiping' && player && pendingCards(state, player).length > 0) return state;

  const { deckIds, settings } = state;
  for (let { round } = state; ; round += 1) {
    const open: PassAndPlayState = { ...state, round, lastVotedId: null };
    const next = open.players.findIndex((person) => pendingCards(open, person).length > 0);
    if (next >= 0) return { ...open, phase: 'handoff', turn: next };
    const winnerId = matchOfRound(open);
    if (winnerId !== undefined) return finish(open, winnerId);
    if ((round + 1) * settings.roundSize >= deckIds.length) return { ...open, phase: 'tiebreak' };
  }
}

/** With an empty deck it starts in the tiebreak, where the filters can be loosened. */
export const createPassAndPlay = (
  players: PassAndPlayPlayer[],
  deckIds: string[],
  settings: PassAndPlaySettings,
): PassAndPlayState =>
  advance({
    players,
    settings,
    deckIds,
    votes: {},
    phase: 'handoff',
    turn: 0,
    round: 0,
    lastVotedId: null,
    winnerId: null,
  });

const withVotes = (
  state: PassAndPlayState,
  player: PassAndPlayPlayer,
  votes: Record<string, TinderVoteKind>,
) => ({ ...state.votes, [player.id]: votes });

function castVote(state: PassAndPlayState, vote: TinderVoteKind): PassAndPlayState {
  const player = currentPlayer(state);
  const [gameId] = remainingCards(state);
  if (state.phase !== 'swiping' || !player || gameId === undefined) return state;
  if (vote === 'veto' && vetoesLeft(state) <= 0) return state;

  const voted: PassAndPlayState = {
    ...state,
    votes: withVotes(state, player, { ...state.votes[player.id], [gameId]: vote }),
    lastVotedId: gameId,
  };
  return state.settings.matchTiming === 'instant' && isPassAndPlayMatch(voted, gameId)
    ? finish(voted, gameId)
    : advance(voted);
}

function undo(state: PassAndPlayState): PassAndPlayState {
  const player = currentPlayer(state);
  if (state.phase !== 'swiping' || !player || state.lastVotedId === null) return state;
  const votes = { ...state.votes[player.id] };
  Reflect.deleteProperty(votes, state.lastVotedId);
  return { ...state, votes: withVotes(state, player, votes), lastVotedId: null };
}

/** An action that does not fit the moment changes nothing. */
export function playPassAndPlay(
  state: PassAndPlayState,
  action: PassAndPlayAction,
): PassAndPlayState {
  switch (action.type) {
    case 'start_turn':
      return state.phase === 'handoff' ? { ...state, phase: 'swiping' } : state;
    case 'vote':
      return castVote(state, action.vote);
    case 'undo':
      return undo(state);
    case 'stop':
      return state.phase === 'handoff' || state.phase === 'swiping'
        ? { ...state, phase: 'tiebreak', lastVotedId: null }
        : state;
    case 'relax': {
      if (state.phase !== 'tiebreak') return state;
      const deckIds = [...new Set([...state.deckIds, ...action.deckIds])];
      return advance({ ...state, deckIds });
    }
    case 'choose':
      return state.phase === 'tiebreak' &&
        state.deckIds.includes(action.gameId) &&
        !isVetoed(state, action.gameId)
        ? finish(state, action.gameId)
        : state;
  }
}
