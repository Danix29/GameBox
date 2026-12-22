import { describe, expect, it } from 'vitest';
import { calculateMultiplayerElo, type EloPlayer } from '../src/index.ts';

const player = (profileId: string, elo: number, rank: number | null, isWinner = false): EloPlayer => ({
  profileId,
  elo,
  rank,
  isWinner,
});
const deltas = (players: EloPlayer[], k?: number) =>
  calculateMultiplayerElo(players, k).map(({ delta }) => delta);

describe('calculateMultiplayerElo', () => {
  it('moves half the factor between two equals', () => {
    expect(calculateMultiplayerElo([player('a', 1000, 1), player('b', 1000, 2)])).toEqual([
      { profileId: 'a', before: 1000, after: 1016, delta: 16 },
      { profileId: 'b', before: 1000, after: 984, delta: -16 },
    ]);
  });

  it('rewards an upset more than what was expected', () => {
    expect(deltas([player('a', 1000, 1), player('b', 1400, 2)])).toEqual([29, -29]);
    expect(deltas([player('a', 1000, 2), player('b', 1400, 1)])).toEqual([-3, 3]);
  });

  it('counts equal ranks as a draw', () => {
    expect(deltas([player('a', 1000, 1), player('b', 1000, 1)])).toEqual([0, 0]);
    expect(deltas([player('a', 1000, 1), player('b', 1400, 1)])).toEqual([13, -13]);
    expect(deltas([player('a', 1000, 1), player('b', 1000, 2), player('c', 1000, 2)])).toEqual([
      16, -8, -8,
    ]);
  });

  it('shares the points out, so a big table moves no more than a small one', () => {
    const six = Array.from({ length: 6 }, (_, n) => player(String(n), 1000, n + 1));
    expect(deltas(six)).toEqual([16, 10, 3, -3, -10, -16]);
  });

  it('puts whoever has no rank last, unless they won', () => {
    expect(deltas([player('a', 1000, null, true), player('b', 1000, null), player('c', 1000, null)])).toEqual([
      16, -8, -8,
    ]);
    expect(deltas([player('a', 1000, null), player('b', 1000, 3)])).toEqual([-16, 16]);
    expect(
      calculateMultiplayerElo([
        { profileId: 'a', elo: 1000, rank: null },
        { profileId: 'b', elo: 1000, rank: 1 },
      ])[0]?.delta,
    ).toBe(-16);
  });

  it('does not depend on the order of the players and never returns a negative zero', () => {
    const table = [player('a', 1130, 2), player('b', 990, 1), player('c', 1204, 3), player('d', 1000, 3)];
    const sorted = (players: EloPlayer[]) =>
      calculateMultiplayerElo(players).sort((x, y) => (x.profileId < y.profileId ? -1 : 1));
    expect(sorted([...table].reverse())).toEqual(sorted(table));
    expect(deltas([player('a', 1000, 1), player('b', 1000, 1)], -1).every((d) => Object.is(d, 0))).toBe(true);
  });

  it('accepts another factor', () => {
    expect(deltas([player('a', 1000, 1), player('b', 1000, 2)], 64)).toEqual([32, -32]);
  });

  it('changes nothing without a contest', () => {
    const two = [player('a', 1000, 1), player('b', 1000, 2)];
    expect(calculateMultiplayerElo(two, 32, { isCoop: true })).toEqual([]);
    expect(calculateMultiplayerElo([])).toEqual([]);
    expect(calculateMultiplayerElo(two.slice(0, 1))).toEqual([]);
    expect(calculateMultiplayerElo(two.map((one) => ({ ...one, rank: null })))).toEqual([]);
  });
});
