import type { Game, LibraryItem } from './catalog.ts';
import { MATURE_AGE, type GameKind, type LibraryStatus, type SubscriptionSource } from './constants.ts';
import { resolveEffectiveGameSpecs, type GameSpecs } from './specs.ts';
import { normalizeTitle } from './title.ts';

export interface LibraryFilters {
  text: string;
  kind: GameKind | null;
  platformId: string | null;
  status: LibraryStatus | null;
  subscription: SubscriptionSource | null;
  /** How many people want to play. Games that do not say it are left out. */
  players: number | null;
  /** In minutes. Games that do not say it are left out. */
  maxDuration: number | null;
  /** From 1 to 5. Games without a rating are left out. */
  minRating: number | null;
  onlyKnownRules: boolean;
  onlyUnplayed: boolean;
  hideMature: boolean;
}

export const EMPTY_LIBRARY_FILTERS: LibraryFilters = {
  text: '',
  kind: null,
  platformId: null,
  status: null,
  subscription: null,
  players: null,
  maxDuration: null,
  minRating: null,
  onlyKnownRules: false,
  onlyUnplayed: false,
  hideMature: false,
};

export const LIBRARY_SORTS = ['title', 'added', 'shortest', 'easiest', 'rating', 'played'] as const;
export type LibrarySort = (typeof LIBRARY_SORTS)[number];

/** What the shelf needs to know that is not in the library itself. */
export interface LibraryContext {
  sort?: LibrarySort;
  /** So that typing the name of a console finds its games. */
  platformName?: (id: string) => string;
  /** Moment of the last match of each game, in milliseconds. */
  lastPlayed?: ReadonlyMap<string, number>;
}

export interface OwnedGame {
  item: LibraryItem;
  game: Game;
}

export interface LibraryEntry extends OwnedGame {
  /** Expansions in the library that cannot be played without this game, also the wanted ones. */
  expansions: OwnedGame[];
  specs: GameSpecs;
}

/** Unrated games are not hidden: most board games have no rating. */
export const isMature = (game: Pick<Game, 'pegi_rating' | 'min_age'>): boolean =>
  (game.pegi_rating ?? 0) >= MATURE_AGE || (game.min_age ?? 0) >= MATURE_AGE;

/** The server only accepts someone's custom game in the libraries where its creator puts it. */
export const canReuseGame = (game: Pick<Game, 'is_custom' | 'is_mine'>): boolean =>
  !game.is_custom || game.is_mine;

/** Wanted, sold and lost games are listed, but nobody can play with them. */
export const isHeld = (item: Pick<LibraryItem, 'status'>): boolean =>
  item.status !== 'wishlist' && item.status !== 'sold_lost';

/** Stricter than isHeld: a lent copy is still mine, but it is not at home tonight. */
export const isPlayableNow = (item: Pick<LibraryItem, 'status' | 'deleted_at'>): boolean =>
  isHeld(item) && item.status !== 'lent_out' && item.deleted_at === null;

/** Players, duration and difficulty of a game with the expansions this library really has. */
export const resolveOwnedSpecs = (game: Game, expansions: readonly OwnedGame[]): GameSpecs =>
  resolveEffectiveGameSpecs(game, expansions.filter(({ item }) => isHeld(item)).map((owned) => owned.game));

const needsBaseGame = (game: Game) => game.parent_game_id !== null && !game.standalone_playable;

function createMatcher(
  filters: LibraryFilters,
  { platformName, lastPlayed }: LibraryContext,
): (owned: OwnedGame) => boolean {
  const words = filters.text.trim() ? normalizeTitle(filters.text).split(' ') : [];
  const textOf = ({ item, game }: OwnedGame) =>
    [game.normalized_title, normalizeTitle(platformName?.(item.platform_id) ?? ''), normalizeTitle(item.notes ?? '')].join(' ');
  return (owned) => {
    const { item, game } = owned;
    if (filters.kind !== null && game.kind !== filters.kind) return false;
    if (filters.platformId !== null && item.platform_id !== filters.platformId) return false;
    if (filters.status !== null && item.status !== filters.status) return false;
    if (filters.subscription !== null && item.subscription_source !== filters.subscription) return false;
    if (filters.minRating !== null && (item.personal_rating ?? 0) < filters.minRating) return false;
    if (filters.onlyKnownRules && !item.knows_rules) return false;
    if (filters.onlyUnplayed && lastPlayed?.has(game.id)) return false;
    if (words.length === 0) return true;
    const text = textOf(owned);
    return words.every((word) => text.includes(word));
  };
}

/** Counts the expansions that are really there: they may add players or make it longer. */
function fitsTable({ specs }: LibraryEntry, { players, maxDuration }: LibraryFilters): boolean {
  const { min_players: min, max_players: max, duration_min: minutes } = specs;
  if (players !== null) {
    if (min === null && max === null) return false;
    if (players < (min ?? 1) || players > (max ?? Infinity)) return false;
  }
  return maxDuration === null || (minutes !== null && minutes <= maxDuration);
}

/** Smaller goes first. Null means unknown, and that always goes last. */
function sortValue(sort: LibrarySort, { item, game, specs }: LibraryEntry, lastPlayed: LibraryContext['lastPlayed']): number | null {
  switch (sort) {
    case 'title':
      return 0;
    case 'added':
      return -Date.parse(item.created_at);
    case 'shortest':
      return specs.duration_min;
    case 'easiest':
      return specs.weight;
    case 'rating':
      return item.personal_rating === null ? null : -item.personal_rating;
    case 'played': {
      const moment = lastPlayed?.get(game.id);
      return moment === undefined ? null : -moment;
    }
  }
}

/** Joins items with their games, folds expansions into their base game, then filters. */
export function buildLibraryEntries(
  items: readonly LibraryItem[],
  games: ReadonlyMap<string, Game>,
  filters: LibraryFilters,
  context: LibraryContext = {},
): LibraryEntry[] {
  const owned: OwnedGame[] = [];
  for (const item of items) {
    const game = games.get(item.game_id);
    if (game && item.deleted_at === null && !(filters.hideMature && isMature(game))) {
      owned.push({ item, game });
    }
  }

  const expansions = new Map<string, OwnedGame[]>();
  const ownedIds = new Set(owned.map(({ game }) => game.id));
  const roots: OwnedGame[] = [];
  for (const entry of owned) {
    const parentId = entry.game.parent_game_id;
    if (parentId !== null && needsBaseGame(entry.game) && ownedIds.has(parentId)) {
      expansions.set(parentId, [...(expansions.get(parentId) ?? []), entry]);
    } else {
      roots.push(entry);
    }
  }

  const matches = createMatcher(filters, context);
  const { sort = 'title', lastPlayed } = context;
  return roots
    .map((root) => {
      const children = expansions.get(root.game.id) ?? [];
      return { ...root, expansions: children, specs: resolveOwnedSpecs(root.game, children) };
    })
    .filter((entry) => fitsTable(entry, filters) && (matches(entry) || entry.expansions.some(matches)))
    .map((entry) => ({ entry, value: sortValue(sort, entry, lastPlayed) ?? Infinity }))
    .sort((a, b) =>
      a.value === b.value
        ? a.entry.game.normalized_title.localeCompare(b.entry.game.normalized_title, 'es')
        : a.value - b.value)
    .map(({ entry }) => entry);
}
