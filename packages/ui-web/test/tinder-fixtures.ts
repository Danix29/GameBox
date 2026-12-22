import type { TinderPool, TinderProgress, TinderRoomView } from '@gamebox/core';
import { makeGame, ME, uuid } from './fixtures.ts';

const NOW = '2026-12-21T19:00:00.000Z';
export const ROOM = uuid(0x100);
export const OTHER = uuid(0xb);
export const [CATAN, AZUL, RISK] = [uuid(1), uuid(2), uuid(3)] as const;
export const MY_SEAT = uuid(0x201);
export const OTHER_SEAT = uuid(0x202);

export const GAMES = [
  makeGame({ id: CATAN, min_players: 2 }),
  makeGame({ id: AZUL, title: 'Azul', min_players: 2, duration_min: 40 }),
  makeGame({ id: RISK, title: 'Risk', min_players: 2, duration_min: 240 }),
];

export function makeView(
  room: Partial<TinderRoomView['room']> = {},
  changes: Partial<Omit<TinderRoomView, 'room'>> = {},
): TinderRoomView {
  const person = (id: string, profile_id: string, name: string, is_host: boolean) => ({
    id, profile_id, name, is_host, age_tier: 'adult_18_plus' as const, experience_level: 3, joined_at: NOW,
  });
  return {
    room: {
      id: ROOM,
      code: 'ABCDEFGH23',
      group_id: null,
      mode: 'live',
      status: 'swiping',
      active_filters: {},
      deck_version: 1,
      deck_game_ids: [CATAN, AZUL],
      deck_ready: true,
      match_threshold_pct: 100,
      vetoes_per_player: 1,
      matched_game_id: null,
      expires_at: null,
      ...room,
    },
    group_name: null,
    my_participant_id: MY_SEAT,
    is_host: true,
    has_minor: false,
    libraries: { profile_ids: [ME], group_ids: [] },
    participants: [person(MY_SEAT, ME, 'Ana', true), person(OTHER_SEAT, OTHER, 'Berto', false)],
    proposals: [],
    my_votes: [],
    vetoes_left: 1,
    matched_game: null,
    ...changes,
  };
}

export const makeTally = (
  game_id: string,
  changes: Partial<TinderProgress['games'][number]> = {},
): TinderProgress['games'][number] => ({
  game_id, voted_count: 0, vetoed: false, matched: false, yes_count: null, superlike_count: null, ...changes,
});

export const makeProgress = (changes: Partial<TinderProgress> = {}): TinderProgress => ({
  status: 'swiping',
  deck_version: 1,
  matched_game_id: null,
  total_participants: 2,
  games: [],
  people: [],
  ...changes,
});

export const makePool = (games = GAMES): TinderPool => ({
  copies: games.map(({ id }) => ({
    game_id: id,
    owner_user_id: ME,
    platform_id: 'physical_board',
    status: 'owned_physical',
    subscription_source: null,
    text_dependency: null,
    knows_rules: true,
    deleted_at: null,
  })),
  games,
  crossplay: [],
  overrides: [],
  plays: [],
});
