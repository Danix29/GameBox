import 'fake-indexeddb/auto';
import { createExternalGame, type ExternalGame } from '@gamebox/core';
import { createShelfIndex, type ShelfScanDetection } from '@gamebox/core/shelf-scan';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDatabase, db } from '../src/lib/db.ts';
import { UserError } from '../src/lib/errors.ts';
import { importShelf, type Destination } from '../src/lib/importer.ts';
import { ProxyFailure } from '../src/lib/proxy.ts';
import { compressToLimit, fitInside } from '../src/modules/catalog/cover-file.ts';
import { ShelfScan, toShelfEntries, type ScanServices } from '../src/modules/catalog/shelf-scan.svelte.ts';
import { makeGame, makeItem, ME, uuid } from './fixtures.ts';

vi.mock('../src/lib/library-api.ts', () => ({
  upsertGames: (games: ExternalGame[]) => Promise.resolve(games.map(() => crypto.randomUUID())),
}));

const box = (title: string, changes: Partial<ShelfScanDetection> = {}): ShelfScanDetection => ({
  title, kind: 'board', confidence: 'high', ...changes,
});
const board = (id: string, title: string) => createExternalGame({ kind: 'board', title, external_ids: { bgg_id: id } });
const video = (id: string, title: string) => createExternalGame({ kind: 'video', title, external_ids: { igdb_id: id } });
const file = (name = 'a.jpg') => new File(['x'], name);
const BGG: Record<string, ExternalGame> = { '1': board('1', 'Brass: Lancashire'), '2': board('2', 'Brass: Birmingham'), '7': board('7', 'Azul') };

function setup(photos: ShelfScanDetection[][], changes: Partial<ScanServices> = {}) {
  const services = {
    compress: vi.fn<ScanServices['compress']>(() => Promise.resolve(new Blob(['x'], { type: 'image/webp' }))),
    scan: vi.fn<ScanServices['scan']>(() => Promise.resolve({ detections: photos.shift() ?? [], usage: { used: 1, limit: 15 } })),
    searchBgg: vi.fn<ScanServices['searchBgg']>((text) =>
      Promise.resolve(Object.entries(BGG).filter(([, { title }]) => title.startsWith(text.split(' ')[0] ?? '')).map(([bggId]) => ({ bggId })))),
    getBggGames: vi.fn<ScanServices['getBggGames']>((ids) => Promise.resolve(ids.flatMap((id) => BGG[id] ?? []))),
    searchIgdb: vi.fn<ScanServices['searchIgdb']>((text) => Promise.resolve([video('5', text)])),
  };
  Object.assign(services, changes);
  const scan = new ShelfScan(services);
  const settle = () => vi.waitFor(() => { expect(scan.waitingFor).toEqual([]); });
  return { scan, services, settle };
}

describe('ShelfScan', () => {
  it('reads several photos, counts each box once and finds what it is', async () => {
    const { scan, services, settle } = setup([
      [box('Brass Birmingham'), box('Azul')],
      [box('AZUL'), box('Hades', { kind: 'video', platformHint: 'switch', confidence: 'medium' })],
    ]);
    await scan.read([file(), file()]);
    await settle();
    expect(scan.items.map(({ title, isSelected, platformId }) => [title, isSelected, platformId])).toEqual([
      ['Brass: Birmingham', true, 'physical_board'], ['Azul', true, 'physical_board'], ['Hades', false, 'nintendo_switch'],
    ]);
    expect(scan.items[0]?.alternatives.map(({ title }) => title)).toEqual(['Brass: Lancashire']);
    // Descriptions come all together.
    expect(services.getBggGames).toHaveBeenCalledTimes(1);
    expect(scan.photosRead).toBe(2);
    expect(scan.usage).toEqual({ used: 1, limit: 15 });
  });
  it('does not look for what is already there', async () => {
    const { scan, services, settle } = setup([[box('Catan')]]);
    const game = makeGame({ title: 'Catan' });
    scan.setShelf(createShelfIndex([{ item: makeItem({ game_id: game.id }), game }]));
    await scan.read([file()]);
    await settle();
    expect(scan.items[0]).toMatchObject({ alreadyOwned: true, isSelected: false });
    expect(services.searchBgg).not.toHaveBeenCalled();
    // Another shelf does not have it.
    scan.setShelf(createShelfIndex([]));
    expect(scan.items[0]).toMatchObject({ alreadyOwned: false, isSelected: true });
  });
  it('stops at the daily limit and goes on when told to', async () => {
    const refusal = new ProxyFailure({ code: 'SOFT_LIMIT_REACHED', canBypass: true, used: 15, limit: 15 });
    const answer = { detections: [box('Azul')], usage: { used: 16, limit: 15 } };
    const scanService = vi.fn<ScanServices['scan']>().mockRejectedValueOnce(refusal).mockResolvedValue(answer);
    const { scan } = setup([], { scan: scanService });
    await scan.read([file(), file()]);
    expect(scan).toMatchObject({ askToGoOn: true, photosLeft: 2, error: '', usage: { used: 15, limit: 15 } });
    await scan.read([], true);
    expect(scan).toMatchObject({ askToGoOn: false, photosLeft: 0, photosRead: 2 });
    expect(scanService.mock.calls.map(([, bypass]) => bypass)).toEqual([false, true, true]);
  });
  it('says so when there is no way to go on, and keeps the photo to try again', async () => {
    const refusal = new ProxyFailure({ code: 'HARD_LIMIT_REACHED', canBypass: false, used: 60, limit: 60 });
    const { scan } = setup([], { scan: () => Promise.reject(refusal) });
    await scan.read([file()]);
    expect(scan).toMatchObject({ askToGoOn: false, photosLeft: 1 });
    expect(scan.error).toContain('60 fotos');
  });
  it('skips a photo that does not open', async () => {
    const compress = vi.fn<ScanServices['compress']>()
      .mockRejectedValueOnce(new UserError('Esa no se abre.')).mockRejectedValueOnce(new Error('odd')).mockResolvedValue(new Blob());
    const { scan } = setup([[box('Azul')]], { compress });
    await scan.read([file(), file(), file()]);
    expect(scan.notes).toEqual(['Esa no se abre.', 'Una de las fotos no se ha podido abrir.']);
    expect(scan.items).toHaveLength(1);
  });
  it('goes on with the names when a catalog fails', async () => {
    const { scan, settle } = setup([[box('Azul'), box('Hades', { kind: 'video' })]], {
      searchIgdb: () => Promise.reject(new ProxyFailure({ code: 'PROVIDER_NOT_CONFIGURED', provider: 'igdb' })),
      searchBgg: () => Promise.reject(new ProxyFailure({ code: 'INVALID_REQUEST' })),
    });
    await scan.read([file()]);
    await settle();
    expect(scan.items.map(({ game, title }) => [game, title])).toEqual([[null, 'Azul'], [null, 'Hades']]);
    expect(scan.notes).toHaveLength(1);
    expect(scan.notes[0]).toMatch(/IGDB todavía no está activada.*solo con su nombre/);
  });
  it('respects what the person decides while it is still looking', async () => {
    let answer: (found: ExternalGame[]) => void = () => undefined;
    const { scan, settle } = setup([[box('Hades', { kind: 'video' })]], {
      searchIgdb: () => new Promise((resolve) => (answer = resolve)),
    });
    await scan.read([file()]);
    const key = scan.items[0]?.key ?? '';
    scan.rename(key, 'Hades II');
    answer([video('5', 'Hades')]);
    await settle();
    expect(scan.items[0]).toMatchObject({ title: 'Hades II', game: null, isSelected: true });
    scan.choose(key, video('6', 'Hades: Battle Out of Hell'));
    scan.setPlatform(key, 'ps5');
    scan.toggle(key);
    expect(scan.items[0]).toMatchObject({ title: 'Hades: Battle Out of Hell', platformId: 'ps5', isSelected: false });
  });
  it('stops searching, but can still be asked by hand', async () => {
    let next: (found: { bggId: string }[]) => void = () => undefined;
    const { scan, services } = setup([[box('Azul')]]);
    services.searchBgg.mockImplementationOnce(() => new Promise((resolve) => (next = resolve)));
    await scan.read([file()]);
    scan.stopSearching();
    next([{ bggId: '7' }]);
    await vi.waitFor(async () => { expect(await scan.search('board', 'Azul')).toHaveLength(1); });
    expect(services.getBggGames).toHaveBeenCalledTimes(1);
    expect(scan.items[0]?.game).toBeNull();
    expect(await scan.search('video', 'Azul')).toHaveLength(1);
    scan.stop();
    scan.clear();
    expect(scan.items).toEqual([]);
  });
});

describe('saving a shelf', () => {
  const mine: Destination = { owner: { owner_user_id: ME, owner_group_id: null }, visibility: 'friends' };
  beforeEach(async () => {
    vi.stubGlobal('navigator', { onLine: true });
    await clearDatabase(db);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('saves the chosen ones, with their catalog sheet or just their name', async () => {
    const { scan, settle } = setup([[box('Azul'), box('Rareza'), box('Dudoso', { confidence: 'low' })]]);
    await scan.read([file()]);
    await settle();
    expect(await importShelf(toShelfEntries(scan.items, 'owned_physical'), mine, () => undefined)).toEqual({ added: 2, repeated: 0 });
    const games = await db.games.toArray();
    expect(games.map(({ title, is_custom }) => [title, is_custom]).sort()).toEqual([['Azul', false], ['Rareza', true]]);
    const items = await db.user_library_items.toArray();
    expect(items.every(({ status, platform_id }) => status === 'owned_physical' && platform_id === 'physical_board')).toBe(true);
  });
  it('adds another copy only when someone asks for it', async () => {
    const game = makeGame({ id: uuid(1), title: 'Catan' });
    const item = makeItem({ game_id: game.id, owner_user_id: ME, owner_group_id: null, platform_id: 'physical_board' });
    await db.games.put(game);
    await db.user_library_items.put(item);
    const { scan } = setup([[box('Catan')]]);
    scan.setShelf(createShelfIndex([{ item, game }]));
    await scan.read([file()]);
    expect(toShelfEntries(scan.items, 'owned_physical')).toEqual([]);
    scan.toggle(scan.items[0]?.key ?? '');
    expect(await importShelf(toShelfEntries(scan.items, 'owned_physical'), mine, () => undefined)).toEqual({ added: 1, repeated: 0 });
    expect(await db.user_library_items.where('game_id').equals(game.id).count()).toBe(2);
    expect(await db.games.count()).toBe(1);
  });
});

describe('photo of a shelf', () => {
  const SHELF = { width: 1280, height: 1280, bytes: 250 * 1024 };
  it('fits in 1280 pixels and never grows', () => {
    expect(fitInside(4000, 3000, 1, SHELF)).toEqual({ width: 1280, height: 960 });
    expect(fitInside(800, 600, 1, SHELF)).toEqual({ width: 800, height: 600 });
  });
  it('lowers the quality until it weighs less than 250 KB', async () => {
    const encode = vi.fn((width: number, _height: number, quality: number) =>
      Promise.resolve(new Blob([new Uint8Array(Math.round(width * 400 * quality))], { type: 'image/webp' })));
    const blob = await compressToLimit({ width: 4000, height: 3000 }, encode, SHELF);
    expect(blob.size).toBeLessThanOrEqual(SHELF.bytes);
    expect(encode.mock.calls[0]?.[0]).toBe(1280);
    expect(encode.mock.calls.length).toBeGreaterThan(1);
  });
});
