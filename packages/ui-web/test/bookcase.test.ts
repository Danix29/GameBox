import type { Game, LibraryEntry } from '@gamebox/core';
import { describe, expect, it } from 'vitest';
import { arrange, boxOf, labelOf, seedOf, SHELF_HEIGHT, type Shelf, type Unit, letteringOf } from '../src/lib/bookcase.ts';
import { makeGame, makeItem, uuid } from './fixtures.ts';

const COVER = 'https://cf.geekdo-images.com/a.jpg';

function entry(n: number, changes: Partial<Game> = {}): LibraryEntry {
  const game = makeGame({ id: uuid(n), title: `Juego ${n}`, cover_url: COVER, ...changes });
  const { min_players, max_players, best_players, duration_min, weight } = game;
  return {
    game,
    item: makeItem({ id: uuid(1000 + n), game_id: game.id }),
    expansions: [],
    specs: { min_players, max_players, best_players, duration_min, weight } as LibraryEntry['specs'],
  };
}

const KINDS: Partial<Game>[] = [
  { duration_min: 120, weight: 3 },
  { duration_min: 15, weight: 1.1 },
  { duration_min: 30, weight: 1.4 },
  { kind: 'video', cover_url: null, duration_min: null, weight: null },
  { duration_min: 20, weight: 1.05 },
  { duration_min: 45, weight: null, cover_url: null },
];
const many = (count: number) => Array.from({ length: count }, (_, n) => entry(n + 1, KINDS[(n * 7) % KINDS.length]));
const square = () => 120;
const boxes = (unit: Unit) => (unit.kind === 'pile' ? unit.boxes : [unit.box]);
const ids = (shelves: readonly Shelf[]) =>
  shelves.flatMap(({ units }) => units.flatMap((unit) => boxes(unit).map((box) => box.entry.item.id)));

describe('seedOf', () => {
  it('is always the same, from 0 to 1, and far apart for names that are alike', () => {
    const seeds = Array.from({ length: 200 }, (_, n) => seedOf(uuid(n)));
    expect(seeds).toEqual(Array.from({ length: 200 }, (_, n) => seedOf(uuid(n))));
    expect(seeds.every((seed) => seed >= 0 && seed < 1)).toBe(true);
    expect(new Set(seeds).size).toBe(200);
    // Each fifth of the range gets its share.
    for (let fifth = 0; fifth < 5; fifth += 1) {
      expect(seeds.filter((seed) => Math.floor(seed * 5) === fifth).length).toBeGreaterThan(20);
    }
  });
});

describe('boxOf', () => {
  it.each([
    ['a long game', { duration_min: 120, weight: 1.2 }, 'big'],
    ['a difficult one', { duration_min: 30, weight: 2.8 }, 'big'],
    ['a quick one', { duration_min: 15, weight: 1.4 }, 'small'],
    ['a very easy one', { duration_min: 30, weight: 1.05 }, 'small'],
    ['one in between', { duration_min: 45, weight: 1.5 }, 'medium'],
    ['one without data', { duration_min: null, weight: null }, 'medium'],
    ['a video game', { kind: 'video', duration_min: 600, weight: 4 }, 'case'],
    ['a deck of cards', { kind: 'utility', duration_min: 90 }, 'small'],
  ] as const)('gives %s its box', (_, changes, kind) => {
    expect(boxOf(entry(1, changes)).size.kind).toBe(kind);
  });

  it('fits between two boards and can be touched with a finger', () => {
    for (const { size } of many(300).map(boxOf)) {
      expect(size.tall).toBeLessThanOrEqual(SHELF_HEIGHT);
      expect(size.thick).toBeGreaterThanOrEqual(24);
    }
  });
});

describe('arrange', () => {
  it('has nothing to do without games', () => {
    expect(arrange([], 360, square)).toEqual([]);
  });

  it.each([320, 371, 900])('puts every game once on boards of %d px, each with the next ones of the list', (room) => {
    const entries = many(150);
    const shelves = arrange(entries, room, square);
    let from = 0;
    for (const shelf of shelves) {
      const here = ids([shelf]);
      expect(here.toSorted()).toEqual(entries.slice(from, from + here.length).map(({ item }) => item.id).toSorted());
      from += here.length;
    }
    expect(from).toBe(entries.length);
    for (const { units } of shelves) {
      const used = units.reduce((total, { width }) => total + width, 0) + 2 * (units.length - 1);
      expect(used).toBeLessThanOrEqual(room);
    }
  });

  it('piles up only small boxes, up to four, and under the board above', () => {
    const piles = arrange(many(150), 371, square).flatMap(({ units }) => units.filter((unit) => unit.kind === 'pile'));
    expect(piles.length).toBeGreaterThan(0);
    for (const pile of piles) {
      expect(pile.boxes.every(({ size }) => size.kind === 'small')).toBe(true);
      expect(pile.boxes.length).toBeLessThanOrEqual(4);
      expect(pile.boxes.reduce((total, { size }) => total + size.thick, 0)).toBeLessThan(SHELF_HEIGHT);
      expect(pile.width).toBe(Math.max(...pile.boxes.map(({ size }) => size.tall)));
    }
  });

  it('shows the front only of games with a cover, now and then', () => {
    const shelves = arrange(many(150), 371, square);
    const fronts = shelves.flatMap(({ units }) => units.filter((unit) => unit.kind === 'front'));
    expect(fronts.length).toBeGreaterThan(3);
    expect(fronts.length).toBeLessThan(30);
    expect(fronts.every((unit) => unit.kind === 'front' && unit.box.entry.game.cover_url !== null)).toBe(true);
  });

  it('does not leave a board half empty for the sake of a front', () => {
    for (const { units } of arrange(many(300), 371, square).slice(0, -1)) {
      const used = units.reduce((total, { width }) => total + width, 0) + 2 * (units.length - 1);
      // What is left is less than the widest thing that could come next, a pile.
      expect(371 - used).toBeLessThan(118);
    }
  });

  it('leans only the last box, and only when there is room at its side', () => {
    for (const { units } of arrange(many(300), 371, square)) {
      const leaning = units.filter((unit) => unit.kind !== 'pile' && unit.isLeaning);
      if (leaning.length === 0) continue;
      expect(leaning).toEqual([units.at(-1)]);
      const used = units.reduce((total, { width }) => total + width, 0) + 2 * (units.length - 1);
      expect(371 - used).toBeGreaterThanOrEqual(20);
    }
  });

  it('does not move the boards already filled when more games arrive', () => {
    const entries = many(120);
    const before = arrange(entries.slice(0, 60), 371, square);
    const after = arrange(entries, 371, square);
    expect(after.slice(0, before.length - 1)).toEqual(before.slice(0, -1));
  });

  it('never makes a box wider than the board', () => {
    const [shelf] = arrange([1, 2, 3, 4].map((n) => entry(n)), 100, () => 400);
    for (const unit of shelf?.units ?? []) expect(unit.width).toBeLessThanOrEqual(100);
  });
});

describe('labelOf', () => {
  const shelfOf = (...titles: string[]) =>
    arrange(titles.map((title, n) => entry(n + 1, { title })), 2000, square)[0] as Shelf;

  it.each([
    [['¡Aventureros al Tren!', 'Bang!', 'Catan'], 'A–C'],
    [['3 Cerditos', 'Ajedrez'], '#–A'],
    [['Ópera', 'Okoia'], 'O'],
    [['???'], ''],
  ])('reads %j as %j', (titles, label) => {
    expect(labelOf(shelfOf(...titles), 'title')).toBe(label);
  });

  it('says nothing when they do not go by name', () => {
    expect(labelOf(shelfOf('Bang!', 'Catan'), 'added')).toBe('');
  });
});

describe('letteringOf', () => {
  /** What the longest line takes, when the title breaks where it suits best. */
  const length = (title: string, { lines, size }: { lines: number; size: number }, letter: number) => {
    const breaks = [...title.matchAll(/[ -]/g)].map(({ index }) => Math.max(index, title.length - index - 1));
    return (lines === 2 ? Math.min(...breaks) : title.length) * size * letter;
  };

  it('fills the side with a short title, without overflowing its thickness', () => {
    expect(letteringOf('Uno', 130, 30, 0.5)).toEqual({ lines: 1, size: 30 * 0.54 });
    expect(letteringOf('Uno', 130, 90, 0.5)).toEqual({ lines: 1, size: 21 });
  });
  it('breaks a long one in two when there is room for it', () => {
    const title = 'Sherlock: El caso del museo';
    expect(letteringOf(title, 110, 38, 0.5).lines).toBe(2);
    expect(letteringOf(title, 110, 22, 0.5).lines).toBe(1);
  });
  it('never breaks a word', () => {
    expect(letteringOf('Supercalifragilístico', 90, 40, 0.5)).toEqual({ lines: 1, size: 10 });
  });
  it.each(['Agricola', 'Las Torres Gemelas', 'Las Mansiones de la Locura: Segunda Edición', 'Terra-Mystica', 'Colonos Estelares'])(
    'fits %s, unless it would be too small to be read',
    (title) => {
      for (const letter of [0.5, 0.76]) {
        for (const room of [70, 100, 130]) {
          const text = letteringOf(title, room, 38, letter);
          expect(text.size).toBeGreaterThanOrEqual(10);
          if (text.size > 10) expect(length(title, text, letter)).toBeLessThanOrEqual(room + 0.01);
        }
      }
    },
  );
});
