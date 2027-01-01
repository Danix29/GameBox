import type { LibraryEntry } from '@gamebox/core';
import { describe, expect, it } from 'vitest';
import { picksOf } from '../src/lib/picks.ts';
import { makeGame, makeItem, uuid } from './fixtures.ts';

const DAY = 86_400_000;
const entry = (n: number, hasCover = true): LibraryEntry => ({
  game: makeGame({ id: uuid(n), cover_url: hasCover ? 'https://cf.geekdo-images.com/a.jpg' : null }),
  item: makeItem({ id: uuid(1000 + n) }),
  expansions: [],
  specs: { min_players: 2, max_players: 4, best_players: null, duration_min: 30, weight: 2 } as LibraryEntry['specs'],
});
const ids = (entries: readonly LibraryEntry[]) => entries.map(({ game }) => game.id);

describe('picksOf', () => {
  const ten = Array.from({ length: 10 }, (_, n) => entry(n));

  it('has nothing to show without games', () => {
    expect(picksOf([], 3, 0)).toEqual([]);
  });
  it('is the same all day, and others the next one', () => {
    expect(picksOf(ten, 3, 5 * DAY)).toEqual(picksOf(ten, 3, 6 * DAY - 1));
    expect(ids(picksOf(ten, 3, 6 * DAY))).not.toEqual(ids(picksOf(ten, 3, 5 * DAY)));
  });
  it('deals others when asked, without repeating any in the same hand', () => {
    for (let turn = 0; turn < 12; turn += 1) {
      const hand = ids(picksOf(ten, 3, 0, turn));
      expect(new Set(hand).size).toBe(3);
      expect(hand).not.toEqual(ids(picksOf(ten, 3, 0, turn + 1)));
    }
  });
  it('leaves those without a cover for the end', () => {
    const mixed = [entry(1, false), entry(2), entry(3, false), entry(4)];
    expect(ids(picksOf(mixed, 3, 0))).toEqual([uuid(2), uuid(4), uuid(1)]);
    expect(ids(picksOf([entry(1, false)], 3, 9 * DAY, 4))).toEqual([uuid(1)]);
  });
});
