import { describe, expect, it } from 'vitest';
import {
  createPassAndPlay,
  currentPlayer,
  passAndPlayStateSchema,
  playPassAndPlay,
  rankPassAndPlay,
  remainingCards,
  vetoesLeft,
  type PassAndPlayAction,
  type PassAndPlaySettings,
  type PassAndPlayState,
  type TinderVoteKind,
} from '../src/index.ts';

const PLAYERS = ['ana', 'bruno', 'carla'].map((id) => ({ id, name: id }));
const SETTINGS: PassAndPlaySettings = {
  thresholdPct: 100,
  vetoesPerPlayer: 1,
  matchTiming: 'round_end',
  roundSize: 2,
};
const start = (deck: string[], settings: Partial<PassAndPlaySettings> = {}, players = PLAYERS) =>
  createPassAndPlay(players, deck, { ...SETTINGS, ...settings });
const play = (state: PassAndPlayState, ...actions: PassAndPlayAction[]) =>
  actions.reduce(playPassAndPlay, state);
/** A whole turn: takes the phone and votes. */
const turn = (state: PassAndPlayState, ...votes: TinderVoteKind[]) =>
  play(state, { type: 'start_turn' }, ...votes.map((vote) => ({ type: 'vote' as const, vote })));

describe('pass and play', () => {
  it('hides the cards until each player has the phone', () => {
    let state = start(['a', 'b', 'c']);
    expect(state).toMatchObject({ phase: 'handoff', turn: 0, round: 0 });
    expect(playPassAndPlay(state, { type: 'vote', vote: 'yes' })).toBe(state);

    state = play(state, { type: 'start_turn' });
    expect(state.phase).toBe('swiping');
    expect(play(state, { type: 'start_turn' })).toBe(state);
    expect(remainingCards(state)).toEqual(['a', 'b']);
    state = play(state, { type: 'vote', vote: 'yes' });
    expect(remainingCards(state)).toEqual(['b']);
    state = play(state, { type: 'vote', vote: 'no' });
    expect(state).toMatchObject({ phase: 'handoff', turn: 1 });
    expect(currentPlayer(state)?.name).toBe('bruno');
  });

  it('evaluates the match when the round closes, and prefers the most wanted', () => {
    let state = start(['a', 'b', 'c']);
    state = turn(turn(state, 'yes', 'yes'), 'yes', 'superlike');
    expect(state.phase).toBe('handoff');
    state = turn(state, 'yes', 'yes');
    expect(state).toMatchObject({ phase: 'finished', winnerId: 'b' });
    for (const action of [
      { type: 'start_turn' },
      { type: 'vote', vote: 'no' },
      { type: 'undo' },
      { type: 'stop' },
      { type: 'relax', deckIds: ['z'] },
      { type: 'choose', gameId: 'a' },
    ] as const) {
      expect(playPassAndPlay(state, action), action.type).toBe(state);
    }
  });

  it('can end with the very vote that makes the match', () => {
    let state = start(['a', 'b'], { matchTiming: 'instant', thresholdPct: 51 });
    state = turn(state, 'yes', 'no');
    state = turn(state, 'no', 'no');
    expect(state.phase).toBe('handoff');
    state = turn(state, 'yes');
    // Two of three want it: Carla does not even see the second card.
    expect(state).toMatchObject({ phase: 'finished', winnerId: 'a', votes: { carla: { a: 'yes' } } });
  });

  it('goes on round after round and ends in the tiebreak', () => {
    let state = start(['a', 'b', 'c']);
    for (const [index] of PLAYERS.entries()) {
      expect(state).toMatchObject({ round: 0, turn: index });
      state = turn(state, index === 0 ? 'yes' : 'no', 'no');
    }
    expect(state).toMatchObject({ phase: 'handoff', round: 1, turn: 0 });
    state = turn(turn(turn(state, 'superlike'), 'yes'), 'no');
    expect(state.phase).toBe('tiebreak');
    expect(rankPassAndPlay(state)).toMatchObject([
      { gameId: 'c', weightedScore: 3 },
      { gameId: 'a', weightedScore: 1 },
      { gameId: 'b', weightedScore: 0 },
    ]);
    expect(rankPassAndPlay(state, 1)).toHaveLength(1);
    expect(play(state, { type: 'stop' })).toBe(state);
    expect(play(state, { type: 'choose', gameId: 'z' })).toBe(state);
    expect(play(state, { type: 'choose', gameId: 'a' })).toMatchObject({
      phase: 'finished',
      winnerId: 'a',
    });
  });

  it('a veto takes the card from everyone else and never matches', () => {
    let state = start(['a', 'b']);
    state = turn(state, 'yes', 'yes');
    state = play(turn(state, 'veto'), { type: 'vote', vote: 'yes' });
    state = play(state, { type: 'start_turn' });
    expect(remainingCards(state)).toEqual(['b']);
    state = play(state, { type: 'vote', vote: 'no' });
    expect(state.phase).toBe('tiebreak');
    expect(rankPassAndPlay(state).map(({ gameId }) => gameId)).toEqual(['b']);
    expect(play(state, { type: 'choose', gameId: 'a' })).toBe(state);
  });

  it('limits the vetoes of each player in the whole game', () => {
    let state = play(start(['a', 'b', 'c']), { type: 'start_turn' });
    expect(vetoesLeft(state)).toBe(1);
    state = play(state, { type: 'vote', vote: 'veto' });
    expect(vetoesLeft(state)).toBe(0);
    expect(play(state, { type: 'vote', vote: 'veto' })).toBe(state);
    state = play(state, { type: 'vote', vote: 'no' });
    // The others have their own, and the next round does not give Ana hers back.
    expect(vetoesLeft(state)).toBe(1);
    state = turn(turn(state, 'no'), 'no');
    expect(state).toMatchObject({ round: 1, turn: 0 });
    expect(vetoesLeft(state)).toBe(0);
    expect(vetoesLeft(start(['a'], { vetoesPerPlayer: 0 }))).toBe(0);
  });

  it('skips whoever has nothing left to vote', () => {
    // Bruno vetoes the only card, so Carla never gets the phone.
    const state = turn(turn(start(['a']), 'yes'), 'veto');
    expect(state).toMatchObject({ phase: 'tiebreak', turn: 1 });
  });

  it('takes back the last vote of the turn, also a veto', () => {
    let state = play(start(['a', 'b', 'c'], { roundSize: 3 }), { type: 'start_turn' });
    expect(play(state, { type: 'undo' })).toBe(state);
    state = play(state, { type: 'vote', vote: 'yes' }, { type: 'vote', vote: 'veto' }, { type: 'undo' });
    expect(remainingCards(state)).toEqual(['b', 'c']);
    expect(vetoesLeft(state)).toBe(1);
    expect(play(state, { type: 'undo' })).toBe(state);
    // Once the phone is in other hands it is too late.
    state = play(state, { type: 'vote', vote: 'no' }, { type: 'vote', vote: 'no' });
    state = play(state, { type: 'start_turn' });
    expect(play(state, { type: 'undo' })).toBe(state);
  });

  it('can stop at any time', () => {
    const waiting = start(['a', 'b']);
    expect(play(waiting, { type: 'stop' }).phase).toBe('tiebreak');
    expect(play(turn(waiting, 'yes'), { type: 'stop' })).toMatchObject({
      phase: 'tiebreak',
      lastVotedId: null,
    });
  });

  it('goes on with the new cards after loosening the filters', () => {
    let state = turn(turn(turn(start(['a']), 'yes'), 'no'), 'no');
    expect(state.phase).toBe('tiebreak');
    expect(play(state, { type: 'relax', deckIds: ['a'] }).phase).toBe('tiebreak');
    state = play(state, { type: 'relax', deckIds: ['a', 'b', 'c'] });
    expect(state).toMatchObject({ phase: 'handoff', turn: 0, round: 0, deckIds: ['a', 'b', 'c'] });
    expect(remainingCards(state)).toEqual(['b']);
    state = turn(turn(turn(state, 'no'), 'no'), 'no');
    expect(state).toMatchObject({ phase: 'handoff', round: 1 });
    expect(remainingCards(state)).toEqual(['c']);
  });

  it('starts in the tiebreak without cards, and says nothing without players', () => {
    const state = start([]);
    expect(state.phase).toBe('tiebreak');
    expect(rankPassAndPlay(state)).toEqual([]);
    expect(play(state, { type: 'relax', deckIds: ['a'] }).phase).toBe('handoff');
    const nobody = { ...start(['a'], {}, []), phase: 'swiping' as const };
    expect(currentPlayer(nobody)).toBeNull();
    expect(remainingCards(nobody)).toEqual([]);
    expect(vetoesLeft(nobody)).toBe(1);
  });

  it('survives being saved, and rejects what is broken', () => {
    const state = turn(start(['a', 'b', 'c']), 'yes', 'veto');
    expect(passAndPlayStateSchema.parse(JSON.parse(JSON.stringify(state)))).toEqual(state);
    for (const wrong of [
      { players: [] },
      { phase: 'x' },
      { settings: { ...SETTINGS, thresholdPct: 40 } },
      { votes: { ana: { a: 'maybe' } } },
    ]) {
      expect(passAndPlayStateSchema.safeParse({ ...state, ...wrong }).success).toBe(false);
    }
  });

  it('skips thousands of finished rounds at once', () => {
    const deck = Array.from({ length: 5000 }, (_, n) => `g${n}`);
    const seen = Object.fromEntries(deck.map((id) => [id, 'no' as const]));
    const votes = Object.fromEntries(PLAYERS.map(({ id }) => [id, seen]));
    const state = { ...start(deck, { roundSize: 1 }), votes, phase: 'tiebreak' as const };
    expect(play(state, { type: 'relax', deckIds: [] }).phase).toBe('tiebreak');
  });
});
