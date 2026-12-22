import {
  buildRecommenderCandidates,
  buildTinderDeck,
  computeRelaxedFilters,
  readPlaySummaries,
  type Game,
  type RankedGame,
  type RecommenderCandidate,
  type RecommenderFilters,
  type RecommenderParticipant,
  type RelaxedFilters,
  type TinderDeckItem,
  type TinderPool,
  type TinderProgress,
} from '@gamebox/core';
import { builtinPartyCandidates } from '@gamebox/core/party/games';
import { indexCatalog } from '../../lib/catalog-index.ts';
import { pickOverrides } from '../../lib/shelf.ts';

/** What the screen shows. The recommendation is missing when only the game itself is known. */
export interface Card {
  game: Game;
  item: TinderDeckItem | null;
}

export interface RankedCard {
  game: Game;
  points: number;
  yesCount: number;
  superlikeCount: number;
}

export function gatherRoomCandidates(pool: TinderPool): RecommenderCandidate[] {
  const { games, crossplay } = indexCatalog({ ...pool, translations: [] });
  const plays = readPlaySummaries(pool.plays);
  const owned = buildRecommenderCandidates({
    items: pool.copies,
    games,
    crossplay,
    overrides: pickOverrides(pool.overrides),
    plays,
  });
  // The server sends the party games of the app only when the room takes them. Nobody has a copy.
  const known = new Set(owned.map(({ game }) => game.id));
  return [...owned, ...builtinPartyCandidates(plays).filter(({ game: { id } }) => games.has(id) && !known.has(id))];
}

/**
 * The cards of a deck that is already decided, in its order. Ages that I may not know can give
 * me a different recommendation from the one that built it, so every game has a card anyway.
 */
export function describeDeck(
  deckIds: readonly string[],
  candidates: readonly RecommenderCandidate[],
  participants: readonly RecommenderParticipant[],
  filters: RecommenderFilters,
  now = new Date(),
): Card[] {
  const items = new Map(
    buildTinderDeck(candidates, participants, filters, now).map((item) => [item.game.id, item]),
  );
  const games = new Map(candidates.map(({ game }) => [game.id, game]));
  return deckIds.flatMap((id) => {
    const game = games.get(id);
    return game ? [{ game, item: items.get(id) ?? null }] : [];
  });
}

/** Counts as the server gives them, ready to rank. */
export const tallyProgress = ({ games }: Pick<TinderProgress, 'games'>) =>
  new Map(
    games.map(({ game_id, yes_count, superlike_count, vetoed }) => [
      game_id,
      {
        yesCount: yes_count ?? 0,
        superlikeCount: superlike_count ?? 0,
        vetoCount: vetoed ? 1 : 0,
      },
    ]),
  );

export const toRankedCards = (
  ranked: readonly RankedGame[],
  games: ReadonlyMap<string, Game>,
): RankedCard[] =>
  ranked.flatMap(({ gameId, weightedScore, yesCount, superlikeCount }) => {
    const game = games.get(gameId);
    return game ? [{ game, points: weightedScore, yesCount, superlikeCount }] : [];
  });

/** Ids of the cards for a table, best first. */
export const listDeckIds = (
  candidates: readonly RecommenderCandidate[],
  participants: readonly RecommenderParticipant[],
  filters: RecommenderFilters,
  now = new Date(),
): string[] => buildTinderDeck(candidates, participants, filters, now).map(({ game }) => game.id);

export const relaxForToday = (
  filters: RecommenderFilters,
  candidates: readonly RecommenderCandidate[],
  participants: readonly RecommenderParticipant[],
  excludedIds: Iterable<string>,
): RelaxedFilters | null =>
  computeRelaxedFilters(filters, candidates, participants, new Date(), new Set(excludedIds));

export const indexGames = (candidates: readonly RecommenderCandidate[]): ReadonlyMap<string, Game> =>
  new Map(candidates.map(({ game }) => [game.id, game]));

export const indexCards = (cards: readonly Card[]): ReadonlyMap<string, Card> =>
  new Map(cards.map((card) => [card.game.id, card]));

export const listVetoedIds = ({ games }: Pick<TinderProgress, 'games'>): string[] =>
  games.filter(({ vetoed }) => vetoed).map(({ game_id }) => game_id);

/** What one person still has to vote. A card taken back returns to its place, unless vetoed. */
export function listRemaining(
  deck: readonly Card[],
  votedIds: Iterable<string>,
  vetoedIds: Iterable<string>,
  reopenedId: string | null,
): Card[] {
  const voted = new Set(votedIds);
  const vetoed = new Set(vetoedIds);
  return deck.filter(
    ({ game: { id } }) => !vetoed.has(id) && (!voted.has(id) || id === reopenedId),
  );
}
