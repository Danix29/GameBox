import 'fake-indexeddb/auto';
import { createExternalGame, parseLibraryFile, type ExternalGame } from '@gamebox/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDatabase, db } from '../src/lib/db.ts';
import type { GameToSave } from '../src/lib/library-api.ts';
import { compressToLimit, fitInside } from '../src/modules/catalog/cover-file.ts';
import {
  importEntries,
  importRows,
  saveExternalGames,
  withBggDetails,
  type Destination,
} from '../src/modules/catalog/importer.ts';
import { KINDS, options, playersLabel, STATUSES, SUBSCRIPTIONS } from '../src/modules/catalog/labels.ts';
import { pickDescription, translateDescription } from '../src/modules/catalog/translation.ts';
import { makeGame, ME, uuid } from './fixtures.ts';

const server = vi.hoisted(() => ({
  upserts: [] as GameToSave[][],
  ids: new Map<string, string>(),
  shared: [] as string[],
  translate: vi.fn<(text: string) => Promise<string>>(),
  details: vi.fn<(ids: readonly string[]) => Promise<ExternalGame[]>>(),
}));

vi.mock('../src/lib/library-api.ts', () => ({
  upsertGames: (games: GameToSave[]) => {
    server.upserts.push(games);
    return Promise.resolve(
      games.map((game) => {
        const key = Object.values(game.external_ids).join();
        const id = server.ids.get(key) ?? crypto.randomUUID();
        server.ids.set(key, id);
        return id;
      }),
    );
  },
  saveTranslation: (id: string) => Promise.resolve(server.shared.push(id)),
}));
vi.mock('../src/lib/proxy.ts', () => ({
  hasProxy: () => true,
  translate: server.translate,
  getBggGames: server.details,
}));

const mine: Destination = { owner: { owner_user_id: ME, owner_group_id: null }, visibility: 'private' };
const quiet = () => undefined;
const board = (id: string, title: string, changes: Partial<ExternalGame> = {}) =>
  createExternalGame({ kind: 'board', title, external_ids: { bgg_id: id }, ...changes });
const owned = { platform_id: 'physical_board', status: 'owned_physical' } as const;

beforeEach(async () => {
  server.upserts.length = 0;
  server.shared.length = 0;
  server.ids.clear();
  server.translate.mockReset();
  server.details.mockReset();
  vi.stubGlobal('navigator', { onLine: true });
  await clearDatabase(db);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('importing from a provider', () => {
  const expansion = (parents: ExternalGame['parents']) =>
    board('325', 'Navegantes', { standalone_playable: false, parents });
  const catan = { external_ids: { bgg_id: '13' }, title: 'CATAN' };

  it('saves base games first and points expansions to them, keeping the order', async () => {
    const ids = await saveExternalGames(
      [expansion([{ external_ids: { bgg_id: '7' }, title: 'Otro' }, catan]), board('13', 'CATAN')],
      quiet,
    );
    expect(server.upserts.map((batch) => batch.map((game) => game.title))).toEqual([['CATAN'], ['Navegantes']]);
    expect(server.upserts[1]?.[0]?.parent_game_id).toBe(ids[1]);
    expect(await db.games.get(ids[0] ?? '')).toMatchObject({ title: 'Navegantes', parent_game_id: ids[1] });
  });
  it('creates the base game of an expansion when it was not imported', async () => {
    await saveExternalGames([expansion([catan])], quiet);
    expect(server.upserts.map((batch) => batch.map((game) => game.title))).toEqual([['CATAN'], ['Navegantes']]);
  });
  it('does not create base games for what can be played alone', async () => {
    await saveExternalGames([board('1', 'Remake', { parents: [catan] })], quiet);
    expect(server.upserts.flat().map((game) => game.title)).toEqual(['Remake']);
  });
  it('adds each game once per platform and keeps what was there', async () => {
    const entries = [{ game: board('13', 'CATAN'), item: owned }];
    expect(await importEntries([...entries, ...entries], mine)).toEqual({ added: 1, repeated: 1 });
    await db.user_library_items.toCollection().modify({ status: 'lent_out' });
    expect(await importEntries(entries, mine)).toEqual({ added: 0, repeated: 1 });
    expect(await importEntries([{ game: board('13', 'CATAN'), item: { ...owned, platform_id: 'ios' } }], mine))
      .toEqual({ added: 1, repeated: 0 });
    const items = await db.user_library_items.toArray();
    expect(items.map((item) => item.status).sort()).toEqual(['lent_out', 'owned_physical']);
    expect(items[0]).toMatchObject({ owner_user_id: ME, visibility: 'private' });
  });
  it('makes shelf items visible to the group', async () => {
    const shelf: Destination = { owner: { owner_user_id: null, owner_group_id: uuid(0xb) }, visibility: 'private' };
    await importEntries([{ game: board('13', 'CATAN'), item: owned }], shelf);
    expect((await db.user_library_items.toArray())[0]).toMatchObject({ owner_group_id: uuid(0xb), visibility: 'group' });
  });
  it('does not replace a richer local copy', async () => {
    server.ids.set('13', uuid(1));
    await db.games.put(makeGame({ weight: 2.3 }));
    await importEntries([{ game: board('13', 'Pobre'), item: owned }], mine);
    expect(await db.games.get(uuid(1))).toMatchObject({ title: 'Catan', weight: 2.3 });
  });
});

describe('BGG details', () => {
  const collection = (count: number) => ({
    provider: 'bgg' as const,
    entries: Array.from({ length: count }, (_, index) => ({
      game: board(String(index + 1), `Juego ${index + 1}`), personal_rating: null, ...owned,
    })),
  });

  it('asks for unknown games in groups of twenty', async () => {
    await db.games.bulkPut([
      makeGame({ external_ids: { bgg_id: '1' }, min_age: 10 }),
      // A file can know the difficulty of a game and nothing else.
      makeGame({ id: uuid(2), external_ids: { bgg_id: '2' }, min_age: null, motivations: [], weight: 2 }),
    ]);
    server.details.mockImplementation((ids) => Promise.resolve(ids.map((id) => board(id, `Completo ${id}`))));
    const { entries } = await withBggDetails(collection(25), quiet);
    expect(server.details.mock.calls.map(([ids]) => ids.length)).toEqual([20, 4]);
    expect(entries[0]?.game.title).toBe('Juego 1');
    expect(entries[1]?.game.title).toBe('Completo 2');
    expect(entries[24]?.game.title).toBe('Completo 25');
  });
  it('keeps the basic data when the details fail', async () => {
    vi.spyOn(console, 'warn').mockImplementation(quiet);
    server.details.mockRejectedValue(new Error('busy'));
    expect(await withBggDetails(collection(2), quiet)).toEqual({ ...collection(2), isIncomplete: true });
  });
});

describe('importing a file', () => {
  it('uses the shared catalog for known ids and creates the rest once', async () => {
    const { rows } = parseLibraryFile(
      'Name,Source,GameId,Platforms\nPortal 2,Steam,620,PC\nBaraja,,,\nBARAJA,,,Android',
    );
    expect(await importRows(rows, mine, quiet)).toEqual({ added: 3, repeated: 0, isIncomplete: false });
    expect(server.details).not.toHaveBeenCalled();
    expect(server.upserts.flat()).toMatchObject([{ external_ids: { steam_appid: '620' } }]);
    const games = await db.games.toArray();
    expect(games.map((game) => [game.title, game.is_custom]).sort()).toEqual([['Baraja', true], ['Portal 2', false]]);
    expect(await db.sync_outbox.count()).toBe(4);
    expect(await importRows(rows, mine, quiet)).toEqual({ added: 0, repeated: 3, isIncomplete: false });
  });
  it('completes the games with a BGG id, keeping the name and the kind of the file', async () => {
    server.details.mockResolvedValue([
      board('178900', 'Codenames', {
        cover_url: 'https://cf.geekdo-images.com/a/pic1.jpg',
        min_age: 14, min_players: 2, max_players: 8, motivations: ['risas_caos'], weight: 1.3,
      }),
      board('325', 'Seafarers', { standalone_playable: false, parents: [{ external_ids: { bgg_id: '13' }, title: 'CATAN' }] }),
    ]);
    const { rows } = parseLibraryFile(
      'Nombre,Tipo,BGG ID,Plataforma,Min jugadores,Max jugadores,Duracion\n' +
        'Código secreto,fiesta,178900,,4,6,15\nCódigo secreto,fiesta,178900,iOS,,,\n' +
        'Navegantes,,325,,3,4,90\nMus,mesa,,,4,4,',
    );
    expect(await importRows(rows, mine, quiet)).toEqual({ added: 4, repeated: 0, isIncomplete: false });
    expect(server.details.mock.calls).toEqual([[['178900', '325']]]);
    // The first of the two rows of the same game is the one with a duration.
    const saved = new Map(server.upserts.flat().reverse().map((game) => [game.title, game]));
    expect(saved.get('Código secreto')).toMatchObject({
      kind: 'party', min_age: 14, min_players: 2, max_players: 8, duration_min: 15,
      motivations: ['risas_caos'], cover_url: 'https://cf.geekdo-images.com/a/pic1.jpg',
    });
    // BGG did not say how many play, so the file does.
    expect(saved.get('Navegantes')).toMatchObject({ standalone_playable: false, min_players: 3, max_players: 4 });
    expect(saved.has('CATAN')).toBe(true);
  });
  it('never mixes the players of BGG with those of the file', async () => {
    server.details.mockResolvedValue([board('9', 'Nueve', { min_players: 5 })]);
    const { rows } = parseLibraryFile('Nombre,BGG ID,Min jugadores,Max jugadores\nNueve,9,2,4');
    await importRows(rows, mine, quiet);
    expect(server.upserts.flat()).toMatchObject([{ min_players: 5, max_players: null }]);
  });
  it('saves the file and says so when BGG fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(quiet);
    server.details.mockRejectedValue(new Error('busy'));
    const { rows } = parseLibraryFile('Nombre,BGG ID,Duracion\nCatan,13,90');
    expect(await importRows(rows, mine, quiet)).toEqual({ added: 1, repeated: 0, isIncomplete: true });
    expect(server.upserts.flat()).toMatchObject([{ title: 'Catan', duration_min: 90 }]);
  });
  it('never reuses a custom game of someone else, even with the same name', async () => {
    const foreign = makeGame({ title: 'Mus', external_ids: {}, is_custom: true, is_mine: false });
    const own = makeGame({ id: uuid(2), title: 'Tute', external_ids: {}, is_custom: true, is_mine: true });
    const shared = makeGame({ id: uuid(3), title: 'Catan' });
    await db.games.bulkPut([foreign, own, shared]);
    const { rows } = parseLibraryFile('Nombre,Tipo\nMus,board\nTute,board\nCatan,board');
    await importRows(rows, mine, quiet);
    const used = (await db.user_library_items.toArray()).map((item) => item.game_id);
    expect(used).toHaveLength(3);
    expect(used).toEqual(expect.arrayContaining([own.id, shared.id]));
    expect(used).not.toContain(foreign.id);
  });
});

describe('importing the names that the app shows', () => {
  const read = (header: string, label: string) => parseLibraryFile(`Nombre;${header}\nX;${label}`).rows[0];

  it.each(options(KINDS))('type %s', (kind, label) => {
    expect(read('Tipo', label)?.kind).toBe(kind);
  });
  it.each(options(STATUSES))('status %s', (status, label) => {
    expect(read('Estado', label)?.status).toBe(status);
  });
  it.each(options(SUBSCRIPTIONS))('subscription %s', (source, label) => {
    expect(read('Suscripción', label)?.subscription_source).toBe(source);
  });
});

describe('translations', () => {
  const english = { game_id: uuid(1), lang: 'en', description: 'Trade', quick_rules_md: null, source_hash: 'h', translated_at: '2026-12-21T19:00:00Z' };
  const spanish = { ...english, lang: 'es', description: 'Comercia' };

  it('prefers Spanish', () => {
    expect(pickDescription([english, spanish])).toEqual({ text: 'Comercia', isOriginal: false });
    expect(pickDescription([english])).toEqual({ text: 'Trade', isOriginal: true });
    expect(pickDescription([])).toBeNull();
  });
  it('translates once, shares the result and stores it here', async () => {
    await db.games.put(makeGame());
    server.translate.mockResolvedValue('Comercia');
    const all = await Promise.all([translateDescription(makeGame(), [english]), translateDescription(makeGame(), [english])]);
    expect(all).toEqual(['Comercia', 'Comercia']);
    expect(server.translate).toHaveBeenCalledTimes(1);
    expect(server.shared).toEqual([uuid(1)]);
    expect((await db.game_translations.get([uuid(1), 'es']))?.source_hash).toBe('h');
  });
  it('spends no quota without need or connection, and can retry after a failure', async () => {
    const other = { id: uuid(2) };
    expect(await translateDescription(other, [english, spanish])).toBeNull();
    vi.stubGlobal('navigator', { onLine: false });
    expect(await translateDescription(other, [english])).toBeNull();
    vi.stubGlobal('navigator', { onLine: true });
    expect(server.translate).not.toHaveBeenCalled();
    server.translate.mockRejectedValueOnce(new Error('quota')).mockResolvedValueOnce('Comercia');
    await expect(translateDescription(other, [english])).rejects.toThrow('quota');
    expect(await translateDescription(other, [english])).toBe('Comercia');
  });
});

describe('cover compression', () => {
  const blob = (size: number, type = 'image/webp') => new Blob([new Uint8Array(size)], { type });

  it('fits the box without enlarging or stretching', () => {
    expect(fitInside(4000, 3000, 1)).toEqual({ width: 400, height: 300 });
    expect(fitInside(100, 150, 1)).toEqual({ width: 100, height: 150 });
    expect(fitInside(10_000, 1, 1)).toEqual({ width: 400, height: 1 });
  });
  it('lowers quality before size and stops at the first that fits', async () => {
    const tries: [number, number][] = [];
    const result = await compressToLimit({ width: 800, height: 1200 }, (width, _height, quality) => {
      tries.push([width, quality]);
      return Promise.resolve(blob(tries.length < 6 ? 70_000 : 50_000));
    });
    expect(result.size).toBe(50_000);
    expect(tries).toEqual([[400, 0.82], [400, 0.68], [400, 0.52], [400, 0.38], [320, 0.82], [320, 0.68]]);
  });
  it('never returns something over the limit or in another format', async () => {
    const size = { width: 10, height: 10 };
    await expect(compressToLimit(size, () => Promise.resolve(blob(61_441)))).rejects.toThrow('demasiado detalle');
    await expect(compressToLimit(size, () => Promise.resolve(blob(1, 'image/png')))).rejects.toThrow('navegador');
    expect((await compressToLimit(size, () => Promise.resolve(blob(61_440)))).size).toBe(61_440);
  });
});

it('describes player counts', () => {
  expect([[1, 1], [2, 2], [3, 6], [null, 4], [2, null], [null, null]].map(([min = null, max = null]) => playersLabel(min, max)))
    .toEqual(['1 jugador', '2 jugadores', '3 a 6 jugadores', 'Hasta 4', 'Desde 2', null]);
});
