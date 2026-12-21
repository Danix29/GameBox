import 'fake-indexeddb/auto';
import type { CustomGameInput, Game, LibraryDelta, LibraryItem, PushResult } from '@gamebox/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, type GameBoxDatabase } from '../src/lib/db.ts';
import {
  deleteItem,
  editTime,
  ensureOwner,
  saveCustomGame,
  saveItems,
  syncLibrary,
  type LibraryRemote,
} from '../src/lib/library-db.ts';
import { makeCustomGame, makeGame, makeItem, ME, uuid } from './fixtures.ts';

const GROUP = uuid(0xb);
const LATER = '2030-01-01T00:00:00.000Z';

const emptyDelta: LibraryDelta = {
  cursor: '2026-12-21T19:00:00.000Z', group_ids: [], platforms: [], games: [], crossplay: [], translations: [], items: [],
};

/** Accepts everything unless told otherwise, and remembers what it was asked. */
class FakeRemote implements LibraryRemote {
  pushed: { games: CustomGameInput[]; items: LibraryItem[] }[] = [];
  pulled: (string | null)[] = [];
  covers: string[] = [];
  deleted: string[] = [];
  delta: Partial<LibraryDelta> = {};
  answer: (id: string) => Partial<PushResult[number]> = () => ({});
  onPush: () => Promise<void> = () => Promise.resolve();
  onPull: () => Promise<void> = () => Promise.resolve();
  coverError: Error | null = null;

  async push(games: CustomGameInput[], items: LibraryItem[]): Promise<PushResult> {
    this.pushed.push({ games, items });
    await this.onPush();
    const result = (type: 'game' | 'item', id: string) =>
      ({ type, id, status: 'ok' as const, reason: null, ...this.answer(id) });
    return [...games.map(({ id }) => result('game', id)), ...items.map(({ id }) => result('item', id))];
  }
  async pull(since: string | null): Promise<LibraryDelta> {
    this.pulled.push(since);
    await this.onPull();
    return { ...emptyDelta, ...this.delta };
  }
  uploadCover(path: string): Promise<void> {
    if (this.coverError) return Promise.reject(this.coverError);
    this.covers.push(path);
    return Promise.resolve();
  }
  deleteCover(path: string): Promise<void> {
    this.deleted.push(path);
    return Promise.resolve();
  }
}

let db: GameBoxDatabase;
let remote: FakeRemote;
let count = 0;
const sync = () => syncLibrary(db, remote, ME);
const itemIds = async () => (await db.user_library_items.toCollection().primaryKeys()).sort();

beforeEach(async () => {
  db = createDatabase(`test-${(count += 1)}`);
  remote = new FakeRemote();
  await ensureOwner(db, ME);
});
afterEach(() => db.delete());

describe('local writes', () => {
  it('shows the change at once and queues it once, with the last version', async () => {
    const item = makeItem();
    await saveItems(db, [item]);
    await saveItems(db, [{ ...item, status: 'playing' }]);
    expect((await db.user_library_items.get(item.id))?.status).toBe('playing');
    const queue = await db.sync_outbox.toArray();
    expect(queue).toHaveLength(1);
    expect(queue[0]?.payload).toMatchObject({ status: 'playing' });
  });
  it('dates an edit after the version it changes, even with a slow clock', () => {
    expect(editTime(null, 5)).toBe('1970-01-01T00:00:00.005Z');
    expect(editTime(LATER, 5)).toBe('2030-01-01T00:00:00.001Z');
    expect(editTime('1970-01-01T00:00:00.000Z', 5)).toBe('1970-01-01T00:00:00.005Z');
  });
  it('keeps a deleted item in the queue until the server knows', async () => {
    await deleteItem(db, makeItem());
    expect((await db.user_library_items.get(uuid(100)))?.deleted_at).not.toBeNull();
    expect(await db.sync_outbox.count()).toBe(1);
  });
  it('stores a custom game with its description and matrix, replacing the old ones', async () => {
    const input = makeCustomGame({ description: 'Hola', crossplay: [{ platform_id: 'ios', platform_group_id: 1 }] });
    await saveCustomGame(db, input);
    expect(await db.games.get(input.id)).toMatchObject({ is_custom: true, is_mine: true, normalized_title: 'la bolita' });
    await saveCustomGame(db, { ...input, description: '', crossplay: [] });
    expect(await db.game_translations.count()).toBe(0);
    expect(await db.game_crossplay_matrix.count()).toBe(0);
  });
  it('refuses a cover over the limit before touching anything', async () => {
    const input = makeCustomGame({ cover_url: `manual-covers/${ME}/${uuid(5)}.webp` });
    await expect(saveCustomGame(db, input, new Blob([new Uint8Array(61 * 1024)]))).rejects.toThrow('cover_too_large');
    expect(await db.games.count()).toBe(0);
  });
});

describe('sending', () => {
  it('sends games before items and empties the queue', async () => {
    const game = makeCustomGame();
    await saveItems(db, [makeItem({ game_id: game.id })]);
    await saveCustomGame(db, game);
    remote.delta = { items: [makeItem({ game_id: game.id })] };
    expect(await sync()).toEqual({ rejected: [] });
    expect(remote.pushed).toHaveLength(1);
    expect(remote.pushed[0]?.games[0]?.id).toBe(game.id);
    expect(await db.sync_outbox.count()).toBe(0);
  });
  it('splits a long queue and keeps games in the first batches', async () => {
    await saveItems(db, Array.from({ length: 501 }, (_, i) => makeItem({ id: uuid(1000 + i) })));
    await saveCustomGame(db, makeCustomGame());
    await sync();
    expect(remote.pushed.map(({ games, items }) => [games.length, items.length])).toEqual([[1, 499], [0, 2]]);
  });
  it('keeps everything when the connection drops', async () => {
    await saveItems(db, [makeItem()]);
    remote.onPush = () => Promise.reject(new TypeError('Failed to fetch'));
    await expect(sync()).rejects.toThrow('Failed to fetch');
    expect(await db.sync_outbox.count()).toBe(1);
    expect(await itemIds()).toEqual([uuid(100)]);
  });
  it('does not lose an edit made while the previous one was travelling', async () => {
    await saveItems(db, [makeItem()]);
    remote.onPush = () => saveItems(db, [makeItem({ status: 'completed' })]);
    remote.delta = { items: [makeItem({ status: 'owned_physical' })] };
    await sync();
    expect((await db.sync_outbox.toArray())[0]?.payload).toMatchObject({ status: 'completed' });
    expect((await db.user_library_items.get(uuid(100)))?.status).toBe('completed');
  });
  it('undoes refused edits by reading everything again', async () => {
    await sync();
    await saveItems(db, [makeItem(), makeItem({ id: uuid(101), status: 'playing' })]);
    remote.answer = (id) => id === uuid(100) ? { status: 'rejected', reason: 'game_not_found' } : { status: 'stale' };
    remote.delta = { games: [makeGame()], items: [makeItem({ id: uuid(101), status: 'completed' })] };
    expect(await sync()).toEqual({ rejected: [{ type: 'item', reason: 'game_not_found' }] });
    expect(remote.pulled).toEqual([null, null]);
    expect(await db.user_library_items.toArray()).toMatchObject([{ id: uuid(101), status: 'completed' }]);
  });
});

describe('receiving', () => {
  it('asks for everything first and then only for changes', async () => {
    remote.delta = { games: [makeGame()], items: [makeItem()] };
    await sync();
    remote.delta = {};
    await sync();
    expect(remote.pulled).toEqual([null, emptyDelta.cursor]);
    expect(await itemIds()).toEqual([uuid(100)]);
  });
  it('removes what was deleted on another device', async () => {
    remote.delta = { items: [makeItem()] };
    await sync();
    remote.delta = { items: [makeItem({ deleted_at: LATER })] };
    await sync();
    expect(await itemIds()).toEqual([]);
  });
  it('drops the shelf of a group that is no longer mine', async () => {
    const shelf = makeItem({ id: uuid(102), owner_user_id: null, owner_group_id: GROUP });
    remote.delta = { group_ids: [GROUP], items: [makeItem(), shelf] };
    await sync();
    expect(await itemIds()).toEqual([uuid(100), uuid(102)]);
    remote.delta = { group_ids: [] };
    await sync();
    expect(await itemIds()).toEqual([uuid(100)]);
  });
  it('replaces matrix and translations of a changed game, not of the others', async () => {
    const row = (platform_id: string, game_id = uuid(1)) => ({ game_id, platform_id, platform_group_id: 1 });
    remote.delta = { games: [makeGame(), makeGame({ id: uuid(2) })], crossplay: [row('steam'), row('xbox'), row('ios', uuid(2))] };
    await sync();
    remote.delta = { games: [makeGame()], crossplay: [row('steam')] };
    await sync();
    expect((await db.game_crossplay_matrix.toArray()).map((entry) => entry.platform_id).sort()).toEqual(['ios', 'steam']);
  });
  it('a full read keeps the games of queued items and forgets the rest', async () => {
    const games: Game[] = [makeGame(), makeGame({ id: uuid(2) })];
    await db.games.bulkPut(games);
    remote.onPull = () => saveItems(db, [makeItem()]);
    await sync();
    expect(await db.games.toCollection().primaryKeys()).toEqual([uuid(1)]);
    expect(await itemIds()).toEqual([uuid(100)]);
  });
});

describe('covers', () => {
  const path = `manual-covers/${ME}/${uuid(5)}.webp`;
  const game = makeCustomGame({ cover_url: path });
  const blob = new Blob(['webp']);

  it('uploads before the game and removes the old one after replacing it', async () => {
    await saveCustomGame(db, game, blob);
    remote.delta = { games: [makeGame({ id: game.id, cover_url: path, is_custom: true })] };
    remote.onPush = () => { expect(remote.covers).toEqual([path]); return Promise.resolve(); };
    await sync();
    await sync();
    expect(remote.covers).toEqual([path]);
    await saveCustomGame(db, { ...game, cover_url: null });
    await sync();
    expect(remote.deleted).toEqual([path]);
    expect(await db.covers.count()).toBe(0);
  });
  it('waits for the connection but does not insist on a refused file', async () => {
    await saveCustomGame(db, game, blob);
    remote.coverError = new TypeError('Failed to fetch');
    await expect(sync()).rejects.toThrow();
    expect((await db.covers.get(path))?.state).toBe('to_upload');
    remote.coverError = new Error('The object exceeded the maximum allowed size');
    expect((await sync()).rejected).toEqual([{ type: 'cover', reason: 'cover_rejected' }]);
    expect((await db.covers.get(path))?.state).toBe('stored');
  });
});

describe('accounts', () => {
  const profile = { key: 'profile', value: 'x' };

  it('forgets another account but keeps the profile that was just read', async () => {
    await saveItems(db, [makeItem()]);
    await db.snapshots.bulkPut([profile, { key: 'groups', value: [] }]);
    await ensureOwner(db, ME);
    expect(await db.sync_outbox.count()).toBe(1);
    await ensureOwner(db, uuid(0xc));
    expect(await db.sync_outbox.count()).toBe(0);
    expect(await itemIds()).toEqual([]);
    expect(await db.snapshots.toArray()).toEqual([profile]);
  });
  it('writes and sends nothing after signing out', async () => {
    remote.delta = { items: [makeItem()] };
    remote.onPull = () => db.meta.clear();
    await sync();
    expect(await itemIds()).toEqual([]);
    await sync();
    expect(remote.pulled).toHaveLength(1);
  });
});
