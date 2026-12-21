import type { ExternalGame } from './catalog.ts';

/** Provider data is not trusted: a value out of range becomes "unknown". */
export function intInRange(value: unknown, min: number, max: number): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = Math.round(Number(value));
  return number >= min && number <= max ? number : null;
}

export const steamCoverUrl = (appId: string): string =>
  `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900.jpg`;

/** Starting point for a provider game; each provider fills in what it knows. */
export function createExternalGame(
  known: Pick<ExternalGame, 'kind' | 'title' | 'external_ids'> & Partial<ExternalGame>,
): ExternalGame {
  return {
    cover_url: null,
    min_players: null,
    max_players: null,
    best_players: null,
    min_age: null,
    pegi_rating: null,
    duration_min: null,
    weight: null,
    motivations: [],
    multiplayer_mode: known.kind === 'board' ? 'physical_one_copy' : 'single',
    standalone_playable: true,
    description: null,
    parents: [],
    ...known,
  };
}
