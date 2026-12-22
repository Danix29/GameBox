import type { Activity, PlayHistory, PlaySession, PlaySessionInput, SessionPlayer } from '@gamebox/core';
import { historyChecksum } from '@gamebox/core';
import { ME, uuid } from './fixtures.ts';

export const OTHER = uuid(0xb);
export const PLAYED = '2026-12-20T18:00:00.000Z';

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
  client_id: null,
  created_by_profile_id: ME,
  updated_at: PLAYED,
  game_id: uuid(1),
  group_id: null,
  played_at: PLAYED,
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

export const makeInput = (changes: Partial<PlaySessionInput> = {}): PlaySessionInput => ({
  client_id: uuid(0x700),
  game_id: uuid(1),
  group_id: null,
  played_at: PLAYED,
  duration_actual_min: 45,
  difficulty_level: null,
  is_coop: false,
  coop_won: null,
  notes: null,
  visibility: 'friends',
  participants: [
    {
      profile_id: ME,
      guest_name: null,
      rank: 1,
      score: null,
      is_winner: true,
      faction_or_role: null,
      fun_rating: 5,
      perceived_weight: null,
    },
    {
      profile_id: null,
      guest_name: 'Berto',
      rank: 2,
      score: null,
      is_winner: false,
      faction_or_role: null,
      fun_rating: null,
      perceived_weight: null,
    },
  ],
  ...changes,
});

export const makeHistory = (sessions: PlaySession[], changes: Partial<PlayHistory> = {}): PlayHistory => ({
  cursor: '2026-12-21T19:00:00.000Z',
  total: sessions.length,
  checksum: historyChecksum(sessions.map(({ id }) => id)),
  sessions,
  ...changes,
});

export const EMPTY_ACTIVITY: Activity = {
  ratings: [],
  metrics: {} as Activity['metrics'],
  achievements: [],
  unlocked: [],
  borrow_requests: [],
  notifications: [],
};
