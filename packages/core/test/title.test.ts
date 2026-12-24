import { describe, expect, it } from 'vitest';
import { compareKeys, compareNames, normalizeTitle } from '../src/title.ts';

describe('order of titles', () => {
  it('follows the Spanish alphabet for names', () => {
    expect(['Zoe', 'Ñu', 'Óscar', 'Nora', 'ana'].sort(compareNames)).toEqual(['ana', 'Nora', 'Ñu', 'Óscar', 'Zoe']);
  });

  it('gives the same order to normalized titles without knowing about languages', () => {
    const keys = ['Ótelo', 'Catan', 'Azul', '7 Wonders', 'catan', 'Árbol'].map(normalizeTitle);
    expect(keys.toSorted(compareKeys)).toEqual(keys.toSorted(compareNames));
    expect(compareKeys('a', 'a')).toBe(0);
  });
});
