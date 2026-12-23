import type { RecommendationResult, RecommendationWarning } from '@gamebox/core';
import { describe, expect, it } from 'vitest';
import { explainWarning, isStrong, scoreParts, shortRange } from '../src/modules/recommender/explain.ts';

describe('shortRange', () => {
  it.each([
    [null, null, null],
    [2, 4, '2-4'],
    [3, 3, '3'],
    [null, 6, '≤6'],
    [2, null, '2+'],
  ])('%s to %s is %s', (min, max, expected) => {
    expect(shortRange(min, max)).toBe(expected);
  });
});

describe('warnings', () => {
  it('names the platforms only when there are some', () => {
    const warning: RecommendationWarning = { code: 'out_of_range', message: 'Solo hay copia', platformIds: [], participantIds: [] };
    const name = (id: string) => id.toUpperCase();
    expect(explainWarning(warning, name)).toBe('Solo hay copia');
    expect(explainWarning({ ...warning, platformIds: ['ps5', 'xbox'] }, name)).toBe('Solo hay copia (PS5 o XBOX)');
    expect(isStrong(warning)).toBe(true);
  });
});

describe('scoreParts', () => {
  const breakdown = {
    fit: 40, novelty: 10, motivations: 0, bestPlayers: 0, duration: 0, setup: 0,
    knowsRules: 0, cooldown: -5, age: 0, complexity: 0, copies: 0,
  };
  const result = (playCount: number) => ({ breakdown, playCount }) as RecommendationResult;

  it('leaves out what did not count and always shows the sign', () => {
    expect(scoreParts(result(3))).toEqual([
      { label: 'Encaja con quienes jugáis', value: '+40' },
      { label: 'Partidas anteriores', value: '+10' },
      { label: 'Jugado hace poco', value: '-5' },
    ]);
  });
  it('says that a new game has no matches', () => {
    expect(scoreParts(result(0))[1]?.label).toBe('Sin partidas apuntadas');
  });
});
