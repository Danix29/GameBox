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
  hideMature: boolean;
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

function createMatcher(filters: LibraryFilters): (owned: OwnedGame) => boolean {
  const words = filters.text.trim() ? normalizeTitle(filters.text).split(' ') : [];
  return ({ item, game }) =>
    (filters.kind === null || game.kind === filters.kind) &&
    (filters.platformId === null || item.platform_id === filters.platformId) &&
    (filters.status === null || item.status === filters.status) &&
    (filters.subscription === null || item.subscription_source === filters.subscription) &&
    words.every((word) => game.normalized_title.includes(word));
}

/** Joins items with their games, folds expansions into their base game, then filters. */
export function buildLibraryEntries(
  items: readonly LibraryItem[],
  games: ReadonlyMap<string, Game>,
  filters: LibraryFilters,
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

  const matches = createMatcher(filters);
  return roots
    .map((root) => {
      const children = expansions.get(root.game.id) ?? [];
      return { ...root, expansions: children, specs: resolveOwnedSpecs(root.game, children) };
    })
    .filter((entry) => matches(entry) || entry.expansions.some(matches))
    .sort((a, b) => a.game.normalized_title.localeCompare(b.game.normalized_title, 'es'));
}
