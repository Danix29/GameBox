import 'fake-indexeddb/auto';
import { createExternalGame, type ExternalGame } from '@gamebox/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDatabase, db } from '../src/lib/db.ts';
import { BoardSearch, describeEdition, type BoardResult } from '../src/modules/catalog/board-search.svelte.ts';

const proxy = vi.hoisted(() => ({
  search: vi.fn<(text: string) => Promise<BoardResult[]>>(),
  games: vi.fn<(ids: readonly string[]) => Promise<ExternalGame[]>>(),
}));
vi.mock('../src/lib/proxy.ts', () => ({ searchBgg: proxy.search, getBggGames: proxy.games }));

function defer<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
const result = (bggId: string, year: number | null, changes: Partial<BoardResult> = {}): BoardResult =>
  ({ bggId, title: 'Catan: Big Box', year, isExpansion: false, ...changes });
const full = (id: string): ExternalGame =>
  createExternalGame({ kind: 'board', title: 'Catan: Big Box', external_ids: { bgg_id: id }, min_age: 10, cover_url: `https://cf.geekdo-images.com/${id}.jpg` });
const EDITIONS = [result('182880', 2015), result('394723', 2023)];

beforeEach(async () => {
  await clearDatabase(db);
  vi.resetAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  proxy.search.mockResolvedValue(EDITIONS);
  proxy.games.mockImplementation((ids) => Promise.resolve(ids.map(full)));
});
afterEach(() => vi.restoreAllMocks());

describe('BoardSearch', () => {
  it('shows the names at once, and the covers of all of them with a single question', async () => {
    const answer = defer<ExternalGame[]>();
    proxy.games.mockReturnValue(answer.promise);
    const search = new BoardSearch();
    await search.find('  catan big box ');
    expect(proxy.search).toHaveBeenCalledWith('catan big box');
    expect(search.results).toEqual(EDITIONS);
    expect(search.detailsOf('394723')).toBeUndefined();
    answer.resolve([full('182880'), full('394723')]);
    await vi.waitFor(() => { expect(search.detailsOf('394723')?.cover_url).toContain('394723'); });
    expect(proxy.games.mock.calls).toEqual([[['182880', '394723']]]);
  });
  it('asks for nothing else when there are no results', async () => {
    proxy.search.mockResolvedValue([]);
    const search = new BoardSearch();
    await search.find('zzz');
    expect(search.results).toEqual([]);
    expect(proxy.games).not.toHaveBeenCalled();
  });
  it('leaves no old results when a search fails', async () => {
    const search = new BoardSearch();
    await search.find('catan');
    proxy.search.mockRejectedValue(new Error('down'));
    await expect(search.find('azul')).rejects.toThrow('down');
    expect(search.results).toBeNull();
  });
  it('ignores the covers of an earlier search', async () => {
    const old = defer<ExternalGame[]>();
    proxy.games.mockReturnValueOnce(old.promise);
    const search = new BoardSearch();
    await search.find('catan');
    proxy.search.mockResolvedValue([result('7', 2017, { title: 'Azul' })]);
    await search.find('azul');
    await vi.waitFor(() => { expect(search.detailsOf('7')).toBeDefined(); });
    old.resolve([full('182880')]);
    await old.promise;
    await Promise.resolve();
    expect(search.detailsOf('7')).toBeDefined();
    expect(search.detailsOf('182880')).toBeUndefined();
  });
  it('ignores the names of an earlier search that answers late', async () => {
    const late = defer<BoardResult[]>();
    proxy.search.mockReturnValueOnce(late.promise);
    const search = new BoardSearch();
    const first = search.find('catan');
    proxy.search.mockResolvedValue([result('7', 2017)]);
    await search.find('azul');
    late.resolve(EDITIONS);
    await first;
    expect(search.results?.map(({ bggId }) => bggId)).toEqual(['7']);
  });
});

describe('the chosen edition', () => {
  const entry = { platform_id: 'physical_board', status: 'owned_physical', personal_rating: null };

  it('waits for the details that are on their way instead of asking twice', async () => {
    const answer = defer<ExternalGame[]>();
    proxy.games.mockReturnValue(answer.promise);
    const search = new BoardSearch();
    await search.find('catan');
    const chosen = search.read(result('394723', 2023));
    answer.resolve([full('394723')]);
    expect(await chosen).toEqual({ provider: 'bgg', entries: [{ ...entry, game: full('394723') }], isIncomplete: false });
    expect(proxy.games).toHaveBeenCalledTimes(1);
  });
  it('asks again for the one that came without details', async () => {
    proxy.games.mockRejectedValueOnce(new Error('busy'));
    const search = new BoardSearch();
    await search.find('catan');
    expect((await search.read(result('182880', 2015))).entries[0]?.game).toEqual(full('182880'));
    expect(proxy.games).toHaveBeenLastCalledWith(['182880']);
  });
  it('goes in with its name when BGG keeps failing, and says so', async () => {
    proxy.games.mockRejectedValue(new Error('busy'));
    const search = new BoardSearch();
    await search.find('catan');
    const { entries, isIncomplete } = await search.read(result('325', 1997, { title: 'Catan: Seafarers', isExpansion: true }));
    expect(isIncomplete).toBe(true);
    expect(entries[0]?.game).toMatchObject({
      kind: 'board', title: 'Catan: Seafarers', external_ids: { bgg_id: '325' }, standalone_playable: false,
    });
  });
});

describe('describeEdition', () => {
  it.each([
    [result('1', 2015), 'De 2015'],
    [result('1', null), ''],
    [result('1', 1997, { isExpansion: true }), 'Expansión de 1997'],
    [result('1', null, { isExpansion: true }), 'Expansión'],
    // Go is about 2200 BC, and BGG writes zero when it does not know.
    [result('1', -2200), 'De 2200 a. C.'],
    [result('1', 0), ''],
  ])('%o is «%s»', (edition, text) => {
    expect(describeEdition(edition)).toBe(text);
  });
});
