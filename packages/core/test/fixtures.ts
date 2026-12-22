import {
  indexPlays,
  normalizeTitle,
  type Game,
  type GamePlaySummary,
  type LibraryItem,
  type PlaySession,
  type RecommenderCandidate,
  type RecommenderParticipant,
  type SessionPlayer,
} from '../src/index.ts';

export const uuid = (n: number): string =>
  `3f0c5a52-6a53-4c39-9a7f-${n.toString(16).padStart(12, '0')}`;
export const ME = uuid(0xa);
export const GROUP = uuid(0xb);

export function omit<T extends object, K extends keyof T>(
  value: T,
  keys: readonly K[],
): Omit<T, K> {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !keys.some((omitted) => omitted === key)),
  ) as Omit<T, K>;
}

const NOW = '2026-12-21T19:00:00.123456+00:00';

export function makeGame(changes: Partial<Game> = {}): Game {
  const title = changes.title ?? 'Catan';
  return {
    id: uuid(1),
    kind: 'board',
    parent_game_id: null,
    standalone_playable: true,
    title,
    normalized_title: normalizeTitle(title),
    cover_url: null,
    external_ids: {},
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
    is_custom: false,
    is_mine: false,
    created_at: NOW,
    updated_at: NOW,
    ...changes,
  };
}

export function makeItem(changes: Partial<LibraryItem> = {}): LibraryItem {
  return {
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
  };
}

export const makeParticipant = (
  changes: Partial<RecommenderParticipant> = {},
): RecommenderParticipant => ({
  id: ME,
  name: 'Ana',
  ageTier: 'unknown',
  age: null,
  experienceLevel: null,
  hasLibrary: true,
  ...changes,
});

export const makeCandidate = (
  game: Partial<Game> = {},
  { plays = null, ...changes }: Partial<Omit<RecommenderCandidate, 'plays'>> & {
    plays?: GamePlaySummary | null;
  } = {},
): RecommenderCandidate => {
  const full = makeGame(game);
  return {
    game: full,
    copies: [makeItem({ game_id: full.id })],
    expansions: [],
    crossplay: [],
    override: null,
    plays: plays && indexPlays(plays),
    ...changes,
  };
};

export const makePlayer = (changes: Partial<SessionPlayer> = {}): SessionPlayer => ({
  id: uuid(0x900),
  profile_id: ME,
  name: 'Ana',
  rank: null,
  score: null,
  is_winner: false,
  faction_or_role: null,
  fun_rating: null,
  perceived_weight: null,
  elo_before: null,
  elo_after: null,
  ...changes,
});

export const makeSession = (changes: Partial<PlaySession> = {}): PlaySession => ({
  id: uuid(0x800),
  client_id: uuid(0x801),
  created_by_profile_id: ME,
  updated_at: NOW,
  game_id: uuid(1),
  group_id: null,
  played_at: NOW,
  duration_actual_min: null,
  difficulty_level: null,
  is_coop: false,
  coop_won: null,
  notes: null,
  visibility: 'friends',
  game: null,
  participants: [makePlayer()],
  ...changes,
});
