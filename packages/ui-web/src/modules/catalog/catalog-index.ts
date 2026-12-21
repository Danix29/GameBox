import type { CrossplayEntry, Game, GameTranslation, ProfileLibrary } from '@gamebox/core';

/** Everything known about a set of games, indexed for the screens. */
export interface Catalog {
  games: ReadonlyMap<string, Game>;
  crossplay: ReadonlyMap<string, CrossplayEntry[]>;
  translations: ReadonlyMap<string, GameTranslation[]>;
}

function groupByGame<T extends { game_id: string }>(rows: readonly T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.game_id);
    if (group) group.push(row);
    else groups.set(row.game_id, [row]);
  }
  return groups;
}

export const indexCatalog = (data: Omit<ProfileLibrary, 'items'>): Catalog => ({
  games: new Map(data.games.map((game) => [game.id, game])),
  crossplay: groupByGame(data.crossplay),
  translations: groupByGame(data.translations),
});
