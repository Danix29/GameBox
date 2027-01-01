import { compareKeys, type LibraryEntry, type LibrarySort } from '@gamebox/core';

/**
 * A library as it would stand on a real bookcase: big boxes on their side, small ones in piles and,
 * now and then, one that shows its front. Nobody tells us the size of a box, so it is guessed from
 * what is known of the game, and it is always the same for the same game.
 */
export type BoxKind = 'big' | 'medium' | 'small' | 'case';

/** In pixels, as it stands: the side that is seen is `thick` wide. */
export interface BoxSize {
  kind: BoxKind;
  tall: number;
  thick: number;
}

export interface Box {
  entry: LibraryEntry;
  size: BoxSize;
  /** Picks the printing of its side: from 0 to 1, and always the same. */
  seed: number;
}

export type Unit =
  | { kind: 'spine' | 'front'; width: number; box: Box; isLeaning: boolean }
  | { kind: 'pile'; width: number; boxes: readonly Box[] };

export interface Shelf {
  /** Of its first game: it stays the same while more are added at the end. */
  key: string;
  units: readonly Unit[];
}

/** Inks of a printing house, for the games without a cover. */
export const INKS = ['#1f3a4d', '#5b1f24', '#23402f', '#3b2d52', '#6a3d14', '#2b2f36', '#7a2b1c', '#19464a', '#4d4416', '#2c3f6b'] as const;
/** Papers that turn a white lid into a colored side. White letters are read over all of them. */
export const PAPERS = ['#4c6a83', '#7d5f45', '#5d6e4d', '#85565a', '#5f6290', '#3f7072', '#7a6440', '#6d6d6d'] as const;

const pick = (list: readonly string[], seed: number): string => list[Math.floor(seed * 1009) % list.length] ?? '';
export const inkOf = ({ seed }: Box): string => pick(INKS, seed);
export const paperOf = ({ seed }: Box): string => pick(PAPERS, seed);

export interface Lettering {
  lines: 1 | 2;
  size: number;
}
const SMALLEST_PX = 10;
const BIGGEST_PX = 21;
/** In one line, up to this size it pays to use two. */
const SMALL_PX = 13;
const THICK_FOR_TWO_PX = 24;

/**
 * As big as the side allows, in one line or in two. `letter` is how much of its size a letter of
 * that typeface takes along the line. O(words).
 */
export function letteringOf(title: string, room: number, thick: number, letter: number): Lettering {
  const fits = (letters: number) => room / (letters * letter);
  const one = Math.min(fits(title.length), thick * 0.54, BIGGEST_PX);
  if (one < SMALL_PX && thick >= THICK_FOR_TWO_PX) {
    // The break that leaves the shortest of the long lines.
    let longest = title.length;
    for (const { index } of title.matchAll(/[ -]/g)) longest = Math.min(longest, Math.max(index, title.length - index - 1));
    const two = Math.min(fits(longest + 1), thick * 0.36);
    if (two > one) return { lines: 2, size: Math.max(SMALLEST_PX, two) };
  }
  return { lines: 1, size: Math.max(SMALLEST_PX, one) };
}

/** What fits between two boards. */
export const SHELF_HEIGHT = 164;
const PILE_MAX = 4;
/** How far apart the boxes that show their front are. */
const FRONT_EVERY = 6;
const GAP = 2;
/** What a leaning box needs at its side, and the least that makes it worth it. */
const LEAN_ROOM = 20;

const SIZES: Record<BoxKind, readonly [tall: number, thick: number, varies: number]> = {
  big: [148, 38, 0.1],
  medium: [128, 32, 0.12],
  // Lying down in a pile, `tall` is how long it is.
  small: [106, 27, 0.08],
  case: [104, 25, 0.02],
};

/** FNV-1a. Spreads names that are alike, and needs nothing from the device. */
export function seedOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  // The low bits of names that end alike are alike too.
  hash ^= hash >>> 15;
  return (Math.imul(hash, 0x2c1b3c6d) >>> 0) / 2 ** 32;
}

/** Long or difficult games come in big boxes, and quick ones are nearly always a deck of cards. */
function kindOf({ game, specs }: LibraryEntry): BoxKind {
  if (game.kind === 'video') return 'case';
  const minutes = specs.duration_min ?? 30;
  const weight = specs.weight ?? 1.3;
  if (game.kind === 'utility' || minutes <= 20 || weight <= 1.12) return 'small';
  return minutes >= 60 || weight >= 1.9 ? 'big' : 'medium';
}

export function boxOf(entry: LibraryEntry): Box {
  const seed = seedOf(entry.game.id);
  const kind = kindOf(entry);
  const [tall, thick, varies] = SIZES[kind];
  // Two independent wobbles out of one seed.
  const wobble = (by: number) => 1 + (((seed * by) % 1) - 0.5) * 2 * varies;
  return { entry, seed, size: { kind, tall: Math.round(tall * wobble(7)), thick: Math.round(thick * wobble(13)) } };
}

const canShowFront = ({ entry, size }: Box): boolean =>
  entry.game.cover_url !== null && (size.kind === 'big' || size.kind === 'medium');

const pileHeight = (boxes: readonly Box[]): number => boxes.reduce((total, { size }) => total + size.thick, 0);

interface OpenShelf {
  units: Unit[];
  used: number;
  /** Small boxes still find room on top of the last pile. */
  pile: { width: number; boxes: Box[] } | null;
}

const widthOf = (units: readonly Unit[]): number =>
  units.reduce((total, { width }) => total + width, 0) + GAP * Math.max(0, units.length - 1);

/** The last one falls on its neighbors when there is nothing at its side. */
function finish({ units }: OpenShelf, room: number): Shelf {
  const last = units.at(-1);
  const first = units[0];
  const free = room - widthOf(units);
  if (last?.kind === 'spine' && units.length > 2 && free >= LEAN_ROOM && last.box.seed > 0.35) last.isLeaning = true;
  const box = first && (first.kind === 'pile' ? first.boxes[0] : first.box);
  return { key: box?.entry.item.id ?? '', units };
}

/**
 * Fills each board from left to right, in the order of the list; inside of a board, a small box goes
 * on top of the last pile. O(n).
 * `frontWidth` says how wide a box is when it shows its front.
 */
export function arrange(entries: readonly LibraryEntry[], room: number, frontWidth: (box: Box) => number): Shelf[] {
  const shelves: Shelf[] = [];
  let open: OpenShelf = { units: [], used: 0, pile: null };
  let sinceFront = FRONT_EVERY - 3;

  const add = (unit: Unit) => {
    const gap = open.units.length > 0 ? GAP : 0;
    if (open.units.length > 0 && open.used + gap + unit.width > room) {
      shelves.push(finish(open, room));
      open = { units: [], used: 0, pile: null };
    }
    open.used += unit.width + (open.units.length > 0 ? GAP : 0);
    open.units.push(unit);
  };

  for (const entry of entries) {
    const box = boxOf(entry);
    if (box.size.kind === 'small') {
      const { pile } = open;
      const grows = pile ? Math.max(0, box.size.tall - pile.width) : 0;
      if (
        pile && pile.boxes.length < PILE_MAX && open.used + grows <= room &&
        pileHeight(pile.boxes) + box.size.thick <= SHELF_HEIGHT - 20
      ) {
        pile.boxes.push(box);
        pile.width += grows;
        open.used += grows;
        continue;
      }
      const fresh = { kind: 'pile' as const, width: box.size.tall, boxes: [box] };
      add(fresh);
      open.pile = fresh;
      continue;
    }
    sinceFront += 1;
    const wide = Math.min(room, frontWidth(box));
    const left = room - open.used - GAP;
    // Better on its side than leaving half a board empty.
    if (sinceFront >= FRONT_EVERY && canShowFront(box) && (left >= wide || left < box.size.thick)) {
      sinceFront = 0;
      add({ kind: 'front', width: wide, box, isLeaning: false });
    } else {
      add({ kind: 'spine', width: box.size.thick, box, isLeaning: false });
    }
  }
  if (open.units.length > 0) shelves.push(finish(open, room));
  return shelves;
}

/** Without signs or accents: what a library would write on the label. */
const initialOf = (title: string): string => {
  const letter = /[\p{L}\p{N}]/u.exec(title.normalize('NFD'))?.[0] ?? '';
  return /\p{N}/u.test(letter) ? '#' : letter.toLocaleUpperCase('es');
};

const boxesOf = ({ units }: Shelf): readonly Box[] =>
  units.flatMap((unit) => (unit.kind === 'pile' ? unit.boxes : [unit.box]));

/** From which letter to which, when they go by name. Any other order says nothing on a label. */
export function labelOf(shelf: Shelf, sort: LibrarySort): string {
  if (sort !== 'title') return '';
  // A small box may be in a pile that began before its neighbors.
  const games = boxesOf(shelf).map(({ entry }) => entry.game).filter(({ title }) => initialOf(title));
  const [first] = games;
  if (!first) return '';
  let [low, high] = [first, first];
  for (const game of games) {
    if (compareKeys(game.normalized_title, low.normalized_title) < 0) low = game;
    if (compareKeys(game.normalized_title, high.normalized_title) > 0) high = game;
  }
  const from = initialOf(low.title);
  const to = initialOf(high.title);
  return from === to ? from : `${from}–${to}`;
}
