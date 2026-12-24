import type {
  Achievement,
  AppNotification,
  BorrowRequest,
  CrossplayEntry,
  CustomGameInput,
  Game,
  GameTranslation,
  LibraryItem,
  Platform,
  PlayedGame,
  PlayerRating,
  PlaySession,
  PlaySessionInput,
  SessionPlayer,
  UnlockedAchievement,
} from '@gamebox/core';
import type { HangoutChange } from '@gamebox/core/hangouts/changes';
import type { Hangouts } from '@gamebox/core/hangouts/plans';
import type { PartyPack } from '@gamebox/core/party/packs';
import { Dexie, type EntityTable, type Table } from 'dexie';

export interface Snapshot {
  key: string;
  value: unknown;
}

interface OutboxFields {
  /** One entry per row: a later edit replaces the earlier one instead of queueing behind it. */
  key: string;
  /** Changes with every edit, so an answer about an older version never removes a newer one. */
  version: string;
}
export type OutboxEntry = OutboxFields &
  (
    | { type: 'game'; payload: CustomGameInput }
    | { type: 'item'; payload: LibraryItem }
    | ({ type: 'play' } & QueuedPlay)
  );

/** A match written down here that the server may not know yet. */
export interface QueuedPlay {
  payload: PlaySessionInput;
  /** To show it meanwhile. The server works out its own. */
  game: PlayedGame | null;
  names: Record<string, string>;
  /** Changed after it was queued: a first version may have arrived without us knowing. */
  isRevised: boolean;
}

/** The players live in their own table, as on the server. */
export type SessionRow = Omit<PlaySession, 'participants'>;
export type SessionPlayerRow = SessionPlayer & { session_id: string };

export interface CoverRow {
  /** Same value as games.cover_url: manual-covers/<profile>/<uuid>.webp */
  path: string;
  blob: Blob;
  state: 'to_upload' | 'stored' | 'to_delete';
}

export interface MetaRow {
  key: 'owner' | 'cursor' | 'play_cursor' | 'play_full_at' | 'metrics';
  value: string;
}

/** A pack of words. Without an account it waits here, and goes up after signing in. */
export type PackRow = PartyPack & { state: 'synced' | 'to_save' | 'to_delete' };

/** Hangouts that only exist here, besides those of each group. */
export const DEVICE_SCOPE = 'device';
export interface HangoutRow {
  /** The id of a group, or DEVICE_SCOPE. */
  scope: string;
  /** As the server gave it. What is still to be sent is applied on top. */
  value: Hangouts;
}
export interface QueuedHangoutChange {
  id: number;
  scope: string;
  change: HangoutChange;
  at: string;
}

export type GameBoxDatabase = Dexie & {
  snapshots: EntityTable<Snapshot, 'key'>;
  games: EntityTable<Game, 'id'>;
  platforms: EntityTable<Platform, 'id'>;
  game_crossplay_matrix: Table<CrossplayEntry, [string, string]>;
  game_translations: Table<GameTranslation, [string, string]>;
  user_library_items: EntityTable<LibraryItem, 'id'>;
  sync_outbox: EntityTable<OutboxEntry, 'key'>;
  covers: EntityTable<CoverRow, 'path'>;
  meta: EntityTable<MetaRow, 'key'>;
  play_sessions: EntityTable<SessionRow, 'id'>;
  session_participants: EntityTable<SessionPlayerRow, 'id'>;
  player_ratings: Table<PlayerRating, [string, string]>;
  borrow_requests: EntityTable<BorrowRequest, 'id'>;
  achievements: EntityTable<Achievement, 'id'>;
  user_achievements: EntityTable<UnlockedAchievement, 'achievement_id'>;
  notification_inbox: EntityTable<AppNotification, 'id'>;
  /** Dice, scores, notes and games in progress. */
  tools: EntityTable<Snapshot, 'key'>;
  party_packs: EntityTable<PackRow, 'id'>;
  hangouts: EntityTable<HangoutRow, 'scope'>;
  hangout_outbox: EntityTable<QueuedHangoutChange, 'id'>;
};

export function createDatabase(name: string): GameBoxDatabase {
  // Its cache keeps a second copy of every table in memory, and copies it again for each reader.
  const database = new Dexie(name, { cache: 'disabled' }) as GameBoxDatabase;
  database.version(1).stores({ snapshots: 'key' });
  database.version(2).stores({
    games: 'id, parent_game_id',
    platforms: 'id',
    game_crossplay_matrix: '[game_id+platform_id], game_id',
    game_translations: '[game_id+lang], game_id',
    user_library_items: 'id, owner_user_id, owner_group_id, game_id',
    sync_outbox: 'key, type',
    covers: 'path, state',
    meta: 'key',
  });
  database.version(3).stores({
    play_sessions: 'id, game_id',
    session_participants: 'id, session_id',
    player_ratings: '[profile_id+game_id]',
    borrow_requests: 'id',
    achievements: 'id',
    user_achievements: 'achievement_id',
    notification_inbox: 'id',
  });
  database.version(4).stores({
    tools: 'key',
    party_packs: 'id, state',
    hangouts: 'scope',
    hangout_outbox: '++id, scope',
  });
  return database;
}

export const db = createDatabase('gamebox');

export const clearDatabase = (database: GameBoxDatabase): Promise<void> =>
  database.transaction('rw', database.tables, async () => {
    await Promise.all(database.tables.map((table) => table.clear()));
  });

/** Everything that whoever used this device without an account may have made. */
export const listGuestTables = (database: GameBoxDatabase): Table[] => [
  database.tools,
  database.party_packs,
  database.hangouts,
];
