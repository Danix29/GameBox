import {
  buildRecommenderCandidates,
  DEFAULT_RECOMMENDER_FILTERS,
  recommenderFiltersSchema,
  recommendGames,
  type CommunityOverride,
  type Game,
  type GamePlaySummary,
  type LibraryItem,
  type RecommenderCandidate,
  type RecommenderFilters,
  type RecommenderParticipant,
} from '@gamebox/core';
import { builtinPartyCandidates, builtinSlugOf } from '@gamebox/core/party/games';
import * as z from 'zod/mini';
import { indexCatalog, type Catalog } from './catalog-index.ts';
import type { PersonPool } from './pools.ts';
import { toolboxHash } from './toolbox-view.ts';

export interface ShelfSources {
  mine: readonly LibraryItem[];
  shelves: readonly LibraryItem[];
  catalog: Pick<Catalog, 'games' | 'crossplay'>;
  theirs: readonly PersonPool[];
  /** Only those of the chosen groups. */
  overrides: readonly CommunityOverride[];
  players: number;
  /** What the people of today have played, by game. */
  plays: ReadonlyMap<string, GamePlaySummary>;
  /** The party games that come with the app. */
  includesBuiltin: boolean;
}

/** Filters kept on this device by an earlier version lack the ones that came later. */
export const savedFiltersSchema = z.pipe(z.transform((value) => (typeof value === 'object' && value !== null ? { ...DEFAULT_RECOMMENDER_FILTERS, ...value } : value)), recommenderFiltersSchema);

/** Where a game of the app is played. Null for any other game: that one is on a shelf. */
export function playNowHash(game: Pick<Game, 'external_ids'>): string | null {
  const slug = builtinSlugOf(game);
  return slug && toolboxHash({ name: 'party', game: slug, roomId: null });
}

/** Games marked "only me" stay off a screen that other people are looking at. */
export const isShownTo = (players: number, item: Pick<LibraryItem, 'visibility'>): boolean =>
  players === 1 || item.visibility !== 'private';

/** With several groups, the one that has played the game most knows best. */
export function pickOverrides(rows: readonly CommunityOverride[]): Map<string, CommunityOverride> {
  const best = new Map<string, CommunityOverride>();
  for (const row of rows) {
    const known = best.get(row.game_id);
    if (!known || row.sample_count > known.sample_count) best.set(row.game_id, row);
  }
  return best;
}

/** The copy on this device wins: it may hold edits that have not been sent yet. */
function joinCatalogs(mine: ShelfSources['catalog'], theirs: readonly PersonPool[]): ShelfSources['catalog'] {
  if (theirs.length === 0) return mine;
  const games = new Map(mine.games);
  const crossplay = new Map(mine.crossplay);
  for (const pool of theirs) {
    const catalog = indexCatalog(pool);
    for (const [id, game] of catalog.games) if (!games.has(id)) games.set(id, game);
    for (const [id, matrix] of catalog.crossplay) if (!crossplay.has(id)) crossplay.set(id, matrix);
  }
  return { games, crossplay };
}

/** Everything that is on the table tonight, from this device and from other people. O(items). */
export function gatherCandidates(sources: ShelfSources): RecommenderCandidate[] {
  const items = sources.mine.filter((item) => isShownTo(sources.players, item));
  items.push(...sources.shelves);
  for (const pool of sources.theirs) items.push(...pool.items);
  const { games, crossplay } = joinCatalogs(sources.catalog, sources.theirs);
  const owned = buildRecommenderCandidates({
    items: items.filter((item) => item.deleted_at === null),
    games,
    crossplay,
    overrides: pickOverrides(sources.overrides),
    plays: sources.plays,
  });
  if (!sources.includesBuiltin) return owned;
  const known = new Set(owned.map(({ game }) => game.id));
  return [...owned, ...builtinPartyCandidates(sources.plays).filter(({ game }) => !known.has(game.id))];
}

export const rankForToday = (
  candidates: readonly RecommenderCandidate[],
  participants: readonly RecommenderParticipant[],
  filters: RecommenderFilters,
) => recommendGames(candidates, participants, filters, new Date());
