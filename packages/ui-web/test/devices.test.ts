import 'fake-indexeddb/auto';
import type { DetectedLocalGame, LibraryItem } from '@gamebox/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDatabase, db } from '../src/lib/db.ts';
import type { Destination } from '../src/lib/importer.ts';
import type { GameToSave } from '../src/lib/library-api.ts';
import { parseDesktopConfig, ROM_PLATFORMS } from '../src/modules/devices/desktop-config.ts';
import { saveScan, scanKey, toImportedRow, toScannedItems } from '../src/modules/devices/scan.ts';
import { makeGame, makeItem, ME, uuid } from './fixtures.ts';

const server = vi.hoisted(() => ({ upserts: [] as GameToSave[], isDown: false }));
vi.mock('../src/lib/library-api.ts', () => ({
  upsertGames: (games: GameToSave[]) => {
    if (server.isDown) return Promise.reject(new TypeError('Failed to fetch'));
    server.upserts.push(...games);
    return Promise.resolve(games.map(() => crypto.randomUUID()));
  },
}));
vi.mock('../src/lib/proxy.ts', () => ({ getBggGames: () => Promise.reject(new Error('not used')) }));

const mine: Destination = { owner: { owner_user_id: ME, owner_group_id: null }, visibility: 'private' };
const quiet = () => undefined;
const found = (changes: Partial<DetectedLocalGame> = {}): DetectedLocalGame => ({
  source: 'steam_local',
  platformId: 'steam',
  title: 'Hades',
  normalizedTitle: 'hades',
  externalIds: { steam_appid: '1145360' },
  status: 'installed',
  confidence: 'high',
  ...changes,
});
const androidApp = (confidence: 'high' | 'medium') =>
  found({ source: 'android', platformId: 'android', externalIds: { android_pkg: 'com.bank.app' }, confidence });
const steamItem = (changes: Partial<LibraryItem> = {}) =>
  makeItem({ platform_id: 'steam', status: 'owned_digital', ...changes });
const match = (item: LibraryItem, detected = found()) => ({
  detected,
  item: {
    id: item.id, owner_user_id: ME, platform_id: 'steam', status: item.status, deleted_at: null,
    title: 'Hades', normalized_title: 'hades', external_ids: {},
  },
});

beforeEach(async () => {
  server.upserts.length = 0;
  server.isDown = false;
  await clearDatabase(db);
});

describe('saving a scan', () => {
  it('adds new games and marks the owned ones as installed, all queued for the server', async () => {
    const owned = steamItem();
    await db.user_library_items.put(owned);
    const saved = await saveScan({ toAdd: [found({ title: 'Celeste' })], toMarkInstalled: [match(owned)] }, mine, quiet);

    expect(saved).toBe(2);
    expect(server.upserts).toMatchObject([{ title: 'Celeste', kind: 'video', external_ids: { steam_appid: '1145360' } }]);
    expect(await db.user_library_items.get(owned.id)).toMatchObject({ status: 'installed', notes: owned.notes });
    expect(await db.sync_outbox.where('type').equals('item').count()).toBe(2);
  });

  it('respects what changed since the scan', async () => {
    const wish = steamItem({ id: uuid(101), status: 'wishlist' });
    const deleted = steamItem({ id: uuid(102), deleted_at: '2026-12-22T10:00:00.000Z' });
    await db.user_library_items.bulkPut([wish, deleted]);
    const gone = steamItem({ id: uuid(103) });
    const toMarkInstalled = [wish, deleted, gone].map((item) => match(item));
    expect(await saveScan({ toAdd: [], toMarkInstalled }, mine, quiet)).toBe(0);
    expect((await db.user_library_items.get(wish.id))?.status).toBe('wishlist');
    expect(await db.sync_outbox.count()).toBe(0);
  });

  it('saves nothing by halves when there is no connection', async () => {
    server.isDown = true;
    const owned = steamItem();
    await db.user_library_items.put(owned);
    const changes = { toAdd: [found(), androidApp('medium')], toMarkInstalled: [match(owned)] };
    await expect(saveScan(changes, mine, quiet)).rejects.toThrow('Failed to fetch');
    expect(await db.sync_outbox.count()).toBe(0);
  });

  it('never tells the shared catalog about an app that may not be a game', async () => {
    expect(toImportedRow(androidApp('high')).external_ids).toEqual({ android_pkg: 'com.bank.app' });
    expect(toImportedRow(androidApp('medium')).external_ids).toEqual({});
    // A Steam id says nothing about the person: the store is public.
    expect(toImportedRow(found({ confidence: 'medium' })).external_ids).toEqual({ steam_appid: '1145360' });

    server.isDown = true;
    expect(await saveScan({ toAdd: [androidApp('medium')], toMarkInstalled: [] }, mine, quiet)).toBe(1);
    expect(await db.games.toArray()).toMatchObject([{ title: 'Hades', is_custom: true, external_ids: {} }]);
  });
});

describe('preparing a scan', () => {
  it('joins items with their games and skips the ones without', () => {
    const game = makeGame({ id: uuid(1), title: 'Hades', external_ids: { steam_appid: '1145360' } });
    const items = [steamItem(), steamItem({ id: uuid(101), game_id: uuid(99) })];
    expect(toScannedItems(items, new Map([[game.id, game]]))).toEqual([
      expect.objectContaining({ id: items[0]?.id, normalized_title: 'hades', external_ids: { steam_appid: '1145360' } }),
    ]);
  });
  it('tells apart games with the same name', () => {
    expect(scanKey(found())).not.toBe(scanKey(found({ externalIds: { steam_appid: '1' } })));
    expect(scanKey(found())).not.toBe(scanKey(found({ platformId: 'hydra' })));
  });
});

describe('settings of the computer', () => {
  const defaults = {
    steam: true, epic: true, hydra: true, hydraFolder: null, playnite: true, playniteExport: null, romFolders: [],
  };
  it('looks everywhere until told otherwise, also after a damaged value', () => {
    for (const raw of [null, '{', '7', 'null', '[]']) expect(parseDesktopConfig(raw), String(raw)).toEqual(defaults);
  });
  it('keeps what is valid', () => {
    const romFolders = ROM_PLATFORMS.map(({ id }) => ({ path: `C:\\${id}`, platformId: id }));
    const saved = { ...defaults, steam: false, hydraFolder: 'D:\\Hydra', romFolders };
    expect(parseDesktopConfig(JSON.stringify(saved))).toEqual(saved);
    expect(parseDesktopConfig(JSON.stringify({ ...saved, epic: 'yes', romFolders: [{ path: '', platformId: 'steam' }] })))
      .toEqual({ ...saved, romFolders: [] });
  });
});
