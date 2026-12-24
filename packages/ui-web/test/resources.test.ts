import 'fake-indexeddb/auto';
import Dexie, { type Table } from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod/mini';
import { sharedChunk } from '../build/native-chunks.ts';
import { briefly, forgetBrief } from '../src/lib/brief.ts';
import { db } from '../src/lib/db.ts';
import { formatDate, formatNumber, joinWords } from '../src/lib/formats.ts';
import { shareView } from '../src/lib/shared-view.ts';
import { replaceRows } from '../src/lib/table-writes.ts';
import { follow, untilNextStep, type Beat } from '../src/lib/ticker.ts';
import { flushTools, readTool, writeTool, writeToolSoon } from '../src/lib/tool-store.ts';

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('what several screens ask for', () => {
  it('is asked once a minute, for each key', async () => {
    const load = vi.fn((key: string) => Promise.resolve(`people of ${key}`));
    const people = briefly(load);
    expect(await Promise.all([people('a'), people('a'), people('b')])).toEqual(['people of a', 'people of a', 'people of b']);
    expect(load).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60_000);
    await people('a');
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('is asked again after a failure or a change of mine', async () => {
    const load = vi.fn<(key: string) => Promise<string>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('here');
    const groups = briefly(load);
    await expect(groups()).rejects.toThrow('offline');
    expect(await groups()).toBe('here');
    forgetBrief();
    await groups();
    expect(load).toHaveBeenCalledTimes(3);
  });
});

describe('a view of the database that several screens share', () => {
  it('starts once and stops a while after the last one leaves', () => {
    const stop = vi.fn();
    const start = vi.fn(() => stop);
    const connect = shareView(start, 1000);
    const [first, second] = [connect(), connect()];
    first();
    // Leaving twice counts as one.
    first();
    vi.advanceTimersByTime(5000);
    expect(stop).not.toHaveBeenCalled();
    second();
    vi.advanceTimersByTime(999);
    const third = connect();
    vi.advanceTimersByTime(5000);
    expect([start.mock.calls.length, stop.mock.calls.length]).toEqual([1, 0]);
    third();
    vi.advanceTimersByTime(1000);
    expect(stop).toHaveBeenCalledOnce();
    connect();
    expect(start).toHaveBeenCalledTimes(2);
  });
});

describe('a clock that only wakes when something changes', () => {
  it('knows how long the figure on the screen lasts', () => {
    expect(untilNextStep(2300, 1000)).toBe(300);
    expect(untilNextStep(2000, 1000)).toBe(1000);
    expect(untilNextStep(0, 100)).toBe(100);
  });

  it('sleeps until the end with the screen off, and stops when there is nothing left', () => {
    const page = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal('document', page);
    let beat: Beat | null = { next: 1000, end: 10_000 };
    const step = vi.fn(() => beat);
    const stop = follow(step);
    vi.advanceTimersByTime(3000);
    expect(step).toHaveBeenCalledTimes(4);

    page.hidden = true;
    page.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(9999);
    expect(step).toHaveBeenCalledTimes(5);
    beat = null;
    vi.advanceTimersByTime(1);
    vi.advanceTimersByTime(60_000);
    expect(step).toHaveBeenCalledTimes(6);

    stop();
    page.dispatchEvent(new Event('visibilitychange'));
    expect(step).toHaveBeenCalledTimes(6);
  });
});

describe('writing only what changes', () => {
  class Shelf extends Dexie {
    declare games: Table<{ id: string; title: string }, string>;
    declare pairs: Table<{ a: string; b: string; ok: boolean }, [string, string]>;
    constructor() {
      super('replace-rows');
      this.version(1).stores({ games: 'id', pairs: '[a+b]' });
    }
  }
  const shelf = new Shelf();
  beforeEach(async () => {
    vi.useRealTimers();
    await shelf.games.clear();
    await shelf.pairs.clear();
  });

  it('puts the new and the changed, and deletes what is gone', async () => {
    const before = [{ id: '1', title: 'Catan' }, { id: '2', title: 'Doom' }, { id: '3', title: 'Azul' }];
    await shelf.games.bulkPut(before);
    const [put, remove] = [vi.spyOn(shelf.games, 'bulkPut'), vi.spyOn(shelf.games, 'bulkDelete')];
    const after = [{ id: '1', title: 'Catan' }, { id: '2', title: 'Doom II' }, { id: '4', title: 'Uno' }];
    await replaceRows(shelf.games, before, after);
    expect(await shelf.games.toArray()).toEqual(after);
    expect(put).toHaveBeenCalledWith([after[1], after[2]]);
    expect(remove).toHaveBeenCalledWith(['3']);
    put.mockClear();
    remove.mockClear();
    await replaceRows(shelf.games, after, structuredClone(after));
    expect([put.mock.calls.length, remove.mock.calls.length]).toEqual([0, 0]);
  });

  it('understands keys of several fields', async () => {
    const before = [{ a: 'x', b: '1', ok: true }, { a: 'x', b: '2', ok: true }];
    await shelf.pairs.bulkPut(before);
    await replaceRows(shelf.pairs, before, [{ a: 'x', b: '2', ok: false }]);
    expect(await shelf.pairs.toArray()).toEqual([{ a: 'x', b: '2', ok: false }]);
  });
});

describe('what the tools keep with every tap', () => {
  it('is written once, and read at once', async () => {
    vi.useRealTimers();
    await db.tools.clear();
    const write = vi.spyOn(db.tools, 'bulkPut');
    for (const points of [1, 2, 3]) writeToolSoon('score', points);
    expect(await readTool('score', z.number())).toBe(3);
    expect(await db.tools.count()).toBe(0);
    await flushTools();
    await flushTools();
    expect(write).toHaveBeenCalledOnce();
    expect(await db.tools.get('score')).toEqual({ key: 'score', value: 3 });
    // A direct write wins over what was waiting.
    writeToolSoon('score', 4);
    await writeTool('score', 9);
    await flushTools();
    expect(await readTool('score', z.number())).toBe(9);
  });
});

describe('numbers, dates and names', () => {
  it('speaks Spanish', () => {
    expect([formatNumber(2.345, 'rounded'), formatNumber(4, 'tenths'), formatNumber(12, 'signed')]).toEqual(['2,3', '4,0', '+12']);
    expect([0, 999, 1000, 12_345, -3, 1.5].map((value) => formatNumber(value))).toEqual(
      [0, 999, 1000, 12_345, -3, 1.5].map((value) => new Intl.NumberFormat('es').format(value)),
    );
    expect(formatDate('2026-05-03T10:00:00Z', 'long')).toBe('3 de mayo de 2026');
    expect(joinWords(['Ana', 'Luis', 'Marta'])).toBe('Ana, Luis y Marta');
  });
});

describe('the files that several screens share', () => {
  const modules: Record<string, string[]> = {
    '/app/main.ts': ['/app/first.ts'],
    '/app/first.ts': [],
    '/app/chip.svelte': [],
    '/app/store.ts': ['/node_modules/dexie/index.js', '/app/loop.ts'],
    '/app/loop.ts': ['/app/store.ts'],
    '/app/api.ts': ['/app/store.ts', '/node_modules/@supabase/client.js'],
    '/app/schema.ts': ['/node_modules/zod/index.js'],
    '/app/scan.ts': ['/node_modules/@capacitor/core/index.js'],
    '/node_modules/dexie/index.js': [],
    '/node_modules/@supabase/client.js': [],
    '/node_modules/zod/index.js': [],
    '/node_modules/@capacitor/core/index.js': [],
  };
  const graph = {
    getModuleInfo: (id: string) =>
      modules[id]
        ? {
            isEntry: id === '/app/main.ts',
            importedIds: modules[id],
            importers: Object.keys(modules).filter((other) => modules[other]?.includes(id)),
          }
        : null,
  };

  it('are sorted by the heaviest library they need', () => {
    expect(['chip.svelte', 'schema.ts', 'store.ts', 'loop.ts', 'api.ts'].map((name) => sharedChunk(`/app/${name}`, graph)))
      .toEqual(['common', 'rules', 'data', 'data', 'account']);
  });

  it('leave out the first paint, the libraries, the styles and the native code', () => {
    for (const id of ['/app/first.ts', '/app/scan.ts', '/app/chip.css', '/node_modules/zod/index.js']) {
      expect(sharedChunk(id, graph), id).toBeNull();
    }
  });
});
