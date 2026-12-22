import {
  buildRecommenderCandidates,
  recommendGames,
  type CommunityOverride,
  type GamePlaySummary,
  type LibraryItem,
  type RecommenderCandidate,
  type RecommenderFilters,
  type RecommenderParticipant,
} from '@gamebox/core';
import { indexCatalog, type Catalog } from './catalog-index.ts';
import type { PersonPool } from './pools.ts';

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

/** Everything that is on the table tonight, from this device and from other people. O(items). */
export function gatherCandidates(sources: ShelfSources): RecommenderCandidate[] {
  const items = sources.mine.filter((item) => isShownTo(sources.players, item));
  items.push(...sources.shelves);
  const games = new Map(sources.catalog.games);
  const crossplay = new Map(sources.catalog.crossplay);
  for (const pool of sources.theirs) {
    items.push(...pool.items);
    const catalog = indexCatalog({ ...pool, translations: [] });
    // The copy on this device wins: it may hold edits that have not been sent yet.
    for (const [id, game] of catalog.games) if (!games.has(id)) games.set(id, game);
    for (const [id, matrix] of catalog.crossplay) if (!crossplay.has(id)) crossplay.set(id, matrix);
  }
  return buildRecommenderCandidates({
    items: items.filter((item) => item.deleted_at === null),
    games,
    crossplay,
    overrides: pickOverrides(sources.overrides),
    plays: sources.plays,
  });
}

export const rankForToday = (
  candidates: readonly RecommenderCandidate[],
  participants: readonly RecommenderParticipant[],
  filters: RecommenderFilters,
) => recommendGames(candidates, participants, filters, new Date());
