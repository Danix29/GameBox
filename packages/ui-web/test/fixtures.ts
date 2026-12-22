import { normalizeTitle, type CustomGameInput, type Game, type LibraryItem } from '@gamebox/core';

export const uuid = (n: number): string =>
  `3f0c5a52-6a53-4c39-9a7f-${n.toString(16).padStart(12, '0')}`;
export const ME = uuid(0xa);
export const OTHER = uuid(0xc);
const NOW = '2026-12-21T19:00:00.000Z';

const specs = {
  kind: 'board',
  parent_game_id: null,
  standalone_playable: true,
  cover_url: null,
  min_players: 3,
  max_players: 4,
  best_players: null,
  min_age: null,
  pegi_rating: null,
  duration_min: 60,
  setup_min: null,
  weight: 2.3,
  motivations: [],
  table_space: null,
  noise_level: null,
  multiplayer_mode: 'physical_one_copy',
  rules_pdf_url: null,
  tutorial_video_url: null,
  quick_rules_md: null,
} satisfies Partial<Game>;

export function makeGame(changes: Partial<Game> = {}): Game {
  const title = changes.title ?? 'Catan';
  return {
    ...specs,
    id: uuid(1),
    title,
    normalized_title: normalizeTitle(title),
    external_ids: { bgg_id: '13' },
    is_custom: false,
    is_mine: false,
    created_at: NOW,
    updated_at: NOW,
    ...changes,
  };
}

export const makeCustomGame = (changes: Partial<CustomGameInput> = {}): CustomGameInput => ({
  ...specs,
  id: uuid(50),
  title: 'La Bolita',
  description: '',
  crossplay: [],
  ...changes,
});

export const makeItem = (changes: Partial<LibraryItem> = {}): LibraryItem => ({
  id: uuid(100),
  owner_user_id: ME,
  owner_group_id: null,
  game_id: uuid(1),
  platform_id: 'physical_board',
  status: 'owned_physical',
  subscription_source: null,
  edition_language: null,
  text_dependency: null,
  knows_rules: false,
  visibility: 'friends',
  personal_rating: null,
  lent_to_profile_id: null,
  lent_to_name: null,
  notes: null,
  created_at: NOW,
  updated_at: NOW,
  client_updated_at: NOW,
  deleted_at: null,
  ...changes,
});
