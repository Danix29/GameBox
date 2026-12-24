import type { Game, LibraryItem } from './catalog.ts';
import { MATURE_AGE, type GameKind, type LibraryStatus, type Motivation, type SubscriptionSource } from './constants.ts';
import { resolveEffectiveGameSpecs, type GameSpecs } from './specs.ts';
import { compareKeys, normalizeTitle } from './title.ts';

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
  /** From 1 to 5. Games that do not say it are left out. */
  maxWeight: number | null;
  /** Age of the youngest at the table. Games that do not say it are left out. */
  youngest: number | null;
  motivation: Motivation | null;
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
  maxWeight: null,
  youngest: null,
  motivation: null,
  onlyKnownRules: false,
  onlyUnplayed: false,
  hideMature: false,
};

export const LIBRARY_SORTS = ['title', 'added', 'shortest', 'easiest', 'rating', 'played', 'forgotten', 'crowd'] as const;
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

/** A game of the shelf with its text ready to search, which is only written the first time. */
interface IndexedEntry {
  entry: LibraryEntry;
  texts: readonly string[] | null;
}

/** What does not depend on the filters: it is built once for each version of the library. */
export interface LibraryIndex {
  entries: readonly IndexedEntry[];
  platformName: ((id: string) => string) | undefined;
}

/** All but the one that decides what enters the index. */
export type ShelfFilters = Omit<LibraryFilters, 'hideMature'>;
type ItemFilter = (owned: OwnedGame) => boolean;

/** Only the filters that are on, so that a shelf without filters asks nothing. */
function listItemFilters(filters: ShelfFilters, lastPlayed: LibraryContext['lastPlayed']): ItemFilter[] {
  const { kind, platformId, status, subscription, minRating, motivation } = filters;
  const all: ItemFilter[] = [];
  if (kind !== null) all.push(({ game }) => game.kind === kind);
  if (platformId !== null) all.push(({ item }) => item.platform_id === platformId);
  if (status !== null) all.push(({ item }) => item.status === status);
  if (subscription !== null) all.push(({ item }) => item.subscription_source === subscription);
  if (minRating !== null) all.push(({ item }) => (item.personal_rating ?? 0) >= minRating);
  if (motivation !== null) all.push(({ game }) => game.motivations.includes(motivation));
  if (filters.onlyKnownRules) all.push(({ item }) => item.knows_rules);
  if (filters.onlyUnplayed) all.push(({ game }) => !lastPlayed?.has(game.id));
  return all;
}

/** Counts the expansions that are really there: they may add players or make it longer. */
function fitsTable({ game, specs }: LibraryEntry, { players, maxDuration, maxWeight, youngest }: ShelfFilters): boolean {
  const { min_players: min, max_players: max, duration_min: minutes, weight } = specs;
  if (players !== null) {
    if (min === null && max === null) return false;
    if (players < (min ?? 1) || players > (max ?? Infinity)) return false;
  }
  if (maxWeight !== null && (weight === null || weight > maxWeight)) return false;
  if (youngest !== null && (game.min_age === null || game.min_age > youngest)) return false;
  return maxDuration === null || (minutes !== null && minutes <= maxDuration);
}

/** Smaller goes first. Null means unknown, and that always goes last. */
function sortValue(sort: Exclude<LibrarySort, 'title'>, { item, game, specs }: LibraryEntry, lastPlayed: LibraryContext['lastPlayed']): number | null {
  switch (sort) {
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
    case 'forgotten':
      return lastPlayed?.get(game.id) ?? null;
    case 'crowd':
      return specs.max_players === null ? null : -specs.max_players;
  }
}

/** Joins items with their games and folds expansions into their base game, by name. O(n log n). */
export function indexLibrary(
  items: readonly LibraryItem[],
  games: ReadonlyMap<string, Game>,
  { hideMature = false, platformName }: { hideMature?: boolean } & Pick<LibraryContext, 'platformName'> = {},
): LibraryIndex {
  const owned: OwnedGame[] = [];
  const ownedIds = new Set<string>();
  for (const item of items) {
    const game = games.get(item.game_id);
    if (!game || item.deleted_at !== null || (hideMature && isMature(game))) continue;
    owned.push({ item, game });
    ownedIds.add(game.id);
  }

  const expansions = new Map<string, OwnedGame[]>();
  const roots: OwnedGame[] = [];
  for (const entry of owned) {
    const parentId = entry.game.parent_game_id;
    if (parentId === null || !needsBaseGame(entry.game) || !ownedIds.has(parentId)) {
      roots.push(entry);
      continue;
    }
    const siblings = expansions.get(parentId);
    if (siblings) siblings.push(entry);
    else expansions.set(parentId, [entry]);
  }

  const entries = roots
    .sort((a, b) => compareKeys(a.game.normalized_title, b.game.normalized_title))
    .map(({ item, game }) => {
      const children = expansions.get(game.id) ?? [];
      return { entry: { item, game, expansions: children, specs: resolveOwnedSpecs(game, children) }, texts: null };
    });
  return { entries, platformName };
}

/** The game first and then its expansions, each with its platform and its notes. */
function readTexts(indexed: IndexedEntry, platformName: LibraryContext['platformName']): readonly string[] {
  const { entry } = indexed;
  indexed.texts ??= [entry, ...entry.expansions].map(({ item, game }) =>
    [game.normalized_title, normalizeTitle(platformName?.(item.platform_id) ?? ''), normalizeTitle(item.notes ?? '')].join(' '),
  );
  return indexed.texts;
}

/** A game is also found by any of its expansions. O(n), or O(n log n) with another order. */
export function filterLibrary(
  { entries, platformName }: LibraryIndex,
  filters: ShelfFilters,
  { sort = 'title', lastPlayed }: Pick<LibraryContext, 'sort' | 'lastPlayed'> = {},
): LibraryEntry[] {
  const words = filters.text.trim() ? normalizeTitle(filters.text).split(' ') : [];
  const itemFilters = listItemFilters(filters, lastPlayed);
  const isFound = (indexed: IndexedEntry): boolean => {
    const { entry } = indexed;
    if (!fitsTable(entry, filters)) return false;
    if (words.length === 0 && itemFilters.length === 0) return true;
    const texts = words.length > 0 ? readTexts(indexed, platformName) : [];
    const matches = (owned: OwnedGame, place: number) =>
      itemFilters.every((filter) => filter(owned)) && words.every((word) => texts[place]?.includes(word));
    return matches(entry, 0) || entry.expansions.some((owned, index) => matches(owned, index + 1));
  };
  const found: LibraryEntry[] = [];
  for (const indexed of entries) if (isFound(indexed)) found.push(indexed.entry);
  if (sort === 'title') return found;
  // They come by name and the sort is stable, so ties stay by name.
  return found
    .map((entry) => ({ entry, value: sortValue(sort, entry, lastPlayed) ?? Infinity }))
    .sort((a, b) => (a.value === b.value ? 0 : a.value - b.value))
    .map(({ entry }) => entry);
}

/** Both steps at once, for whoever only needs the list one time. */
export const buildLibraryEntries = (
  items: readonly LibraryItem[],
  games: ReadonlyMap<string, Game>,
  filters: LibraryFilters,
  { platformName, ...context }: LibraryContext = {},
): LibraryEntry[] =>
  filterLibrary(
    indexLibrary(items, games, { hideMature: filters.hideMature, ...(platformName && { platformName }) }),
    filters,
    context,
  );
