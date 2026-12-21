import type { Game, LibraryItem } from './catalog.ts';
import type { CrossplayMatrix } from './crossplay.ts';
import type { GameCopies, GamePlaySummary, RecommenderCandidate } from './recommender-types.ts';

export interface CandidateSources {
  /** Items of every chosen library, each once. */
  items: readonly LibraryItem[];
  /** The maps are indexed by game id. */
  games: ReadonlyMap<string, Game>;
  crossplay: ReadonlyMap<string, CrossplayMatrix>;
  overrides?: ReadonlyMap<string, NonNullable<RecommenderCandidate['override']>>;
  plays?: ReadonlyMap<string, GamePlaySummary>;
}

/**
 * Joins the copies of each game and hangs the expansions from their base game, whoever owns
 * them: my expansion works with a friend's box. O(items).
 */
export function buildRecommenderCandidates(sources: CandidateSources): RecommenderCandidate[] {
  const owned = new Map<string, GameCopies>();
  for (const item of sources.items) {
    const known = owned.get(item.game_id);
    if (known) {
      known.copies.push(item);
      continue;
    }
    const game = sources.games.get(item.game_id);
    if (game) owned.set(game.id, { game, copies: [item] });
  }

  const candidates = new Map<string, RecommenderCandidate>();
  for (const [id, { game, copies }] of owned) {
    if (!game.standalone_playable) continue;
    candidates.set(id, {
      game,
      copies,
      expansions: [],
      crossplay: sources.crossplay.get(id) ?? [],
      override: sources.overrides?.get(id) ?? null,
      plays: sources.plays?.get(id) ?? null,
    });
  }
  // An expansion without its base game cannot be played, so it is not a candidate either.
  for (const entry of owned.values()) {
    const { standalone_playable, parent_game_id } = entry.game;
    if (standalone_playable || parent_game_id === null) continue;
    candidates.get(parent_game_id)?.expansions.push(entry);
  }
  return [...candidates.values()];
}
