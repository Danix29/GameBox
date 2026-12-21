import type {
  CrossplayEntry,
  CustomGameInput,
  Game,
  GameTranslation,
  LibraryItem,
  Platform,
} from '@gamebox/core';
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
  ({ type: 'game'; payload: CustomGameInput } | { type: 'item'; payload: LibraryItem });

export interface CoverRow {
  /** Same value as games.cover_url: manual-covers/<profile>/<uuid>.webp */
  path: string;
  blob: Blob;
  state: 'to_upload' | 'stored' | 'to_delete';
}

export interface MetaRow {
  key: 'owner' | 'cursor';
  value: string;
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
};

export function createDatabase(name: string): GameBoxDatabase {
  const database = new Dexie(name) as GameBoxDatabase;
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
  return database;
}

export const db = createDatabase('gamebox');

export const clearDatabase = (database: GameBoxDatabase): Promise<void> =>
  database.transaction('rw', database.tables, async () => {
    await Promise.all(database.tables.map((table) => table.clear()));
  });
