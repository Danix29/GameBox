import type { PlayerRating } from '@gamebox/core';

/** One number for each person: the average of their games, weighted by how much they played. */
export function averageElo(ratings: readonly PlayerRating[]): Map<string, number> {
  const totals = new Map<string, { points: number; games: number }>();
  for (const { profile_id, elo, games_played } of ratings) {
    if (games_played === 0) continue;
    const total = totals.get(profile_id) ?? { points: 0, games: 0 };
    totals.set(profile_id, { points: total.points + elo * games_played, games: total.games + games_played });
  }
  return new Map([...totals].map(([id, { points, games }]) => [id, Math.round(points / games)]));
}
