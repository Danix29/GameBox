import { buildLibraryEntries, EMPTY_LIBRARY_FILTERS, parseLibraryFile } from '@gamebox/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod/mini';
import { gameHash, wantedGame } from '../src/lib/game-link.ts';
import { whenLabel } from '../src/lib/labels.ts';
import { libraryToCsv } from '../src/lib/library-export.ts';
import { recall, remember } from '../src/lib/remember.ts';
import { matchRoute } from '../src/lib/routes.ts';
import { Toasts } from '../src/lib/toasts.svelte.ts';
import { keepAwake } from '../src/lib/wake-lock.ts';
import { DOWNLOAD_PAGE, webLink } from '../src/lib/web-link.ts';
import { detectVisitor, latestDownloads } from '../src/lib/downloads.ts';
import { groupInvite, invitedTo } from '../src/modules/social/invite.ts';
import { fromDraft } from '../src/modules/stats/form.ts';
import { keepUnfinished, readUnfinished } from '../src/modules/stats/unfinished.ts';
import { makeGame, makeItem, ME, uuid } from './fixtures.ts';

function makeStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}
const brokenStorage = {
  getItem: () => { throw new Error('blocked'); },
  setItem: () => { throw new Error('blocked'); },
  removeItem: () => { throw new Error('blocked'); },
};

afterEach(() => vi.unstubAllGlobals());

describe('how a screen was left', () => {
  const schema = z.enum(['title', 'added']);
  it('comes back, unless it is no longer valid', () => {
    vi.stubGlobal('localStorage', makeStorage());
    expect(recall('sort', schema, 'title')).toBe('title');
    remember('sort', 'added');
    expect(recall('sort', schema, 'title')).toBe('added');
    remember('sort', 'something else');
    expect(recall('sort', schema, 'title')).toBe('title');
    localStorage.setItem('gamebox:view:sort', '{broken');
    expect(recall('sort', schema, 'title')).toBe('title');
  });
  it('works without storage', () => {
    vi.stubGlobal('localStorage', brokenStorage);
    expect(() => remember('sort', 'added')).not.toThrow();
    expect(recall('sort', schema, 'title')).toBe('title');
  });
});

describe('short notices', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('go away alone, later when something can be done', () => {
    const toasts = new Toasts();
    toasts.show('Hecho');
    vi.advanceTimersByTime(3600);
    expect(toasts.current).toBeNull();
    toasts.show('Quitado', { label: 'Deshacer', run: vi.fn() });
    vi.advanceTimersByTime(3600);
    expect(toasts.current?.message).toBe('Quitado');
    vi.advanceTimersByTime(5000);
    expect(toasts.current).toBeNull();
  });
  it('stay while someone points at them, and act once', () => {
    const toasts = new Toasts();
    const run = vi.fn();
    toasts.show('Quitado', { label: 'Deshacer', run });
    toasts.hold();
    vi.advanceTimersByTime(60_000);
    expect(toasts.current).not.toBeNull();
    toasts.act();
    toasts.act();
    expect(run).toHaveBeenCalledTimes(1);
    expect(toasts.current).toBeNull();
  });
  it('the last one replaces the one before, with its own time', () => {
    const toasts = new Toasts();
    toasts.show('Uno');
    vi.advanceTimersByTime(3000);
    toasts.show('Dos');
    vi.advanceTimersByTime(3000);
    expect(toasts.current?.message).toBe('Dos');
  });
});

describe('links', () => {
  beforeEach(() => vi.stubGlobal('location', { origin: 'https://gamebox.test', pathname: '/app/' }));

  it('a game opens in the library from any section', () => {
    expect(matchRoute(gameHash(uuid(1))).path).toBe('/biblioteca');
    expect(wantedGame(gameHash(uuid(1)))).toBe(uuid(1));
    expect(wantedGame('#/biblioteca')).toBe('');
  });
  it('made inside an app, they still work for others', () => {
    expect(webLink('#/tinder', 'web')).toBe('https://gamebox.test/app/#/tinder');
    for (const shell of ['android', 'desktop'] as const) {
      expect(webLink('#/tinder', shell)).toBe('https://danix29.github.io/GameBox/#/tinder');
    }
  });
  it('the page to download the app is the published one', () => {
    expect(DOWNLOAD_PAGE).toBe('https://danix29.github.io/GameBox/#/dispositivos');
    const route = matchRoute(new URL(DOWNLOAD_PAGE).hash);
    expect(route).toMatchObject({ path: '/dispositivos', requiresAccount: false });
  });
  it('an invitation brings the code of the group, and nothing that is not one', () => {
    const link = groupInvite('ABCDEFGH23');
    expect(matchRoute(new URL(link).hash).path).toBe('/grupos');
    expect(invitedTo(new URL(link).hash)).toBe('ABCDEFGH23');
    expect(invitedTo('#/grupos?codigo=abcde-fgh23')).toBe('ABCDEFGH23');
    expect(invitedTo('#/grupos?codigo=<script>')).toBe('');
    expect(invitedTo('#/grupos')).toBe('');
  });
});

describe('downloading the app', () => {
  it.each([
    ['Mozilla/5.0 (Linux; Android 16; SM-S918B)', 5, 'android'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)', 5, 'ios'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5, 'ios'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0, 'other'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10, 'windows'],
    ['Mozilla/5.0 (X11; Linux x86_64)', 0, 'other'],
  ])('%s', (userAgent, maxTouchPoints, visitor) => {
    expect(detectVisitor({ userAgent, maxTouchPoints })).toBe(visitor);
  });
  it('says nothing when GitHub does not answer well', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 403 }));
    expect(await latestDownloads()).toBeNull();
    vi.stubGlobal('fetch', async () => new Response('<html>'));
    expect(await latestDownloads()).toBeNull();
    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('Failed to fetch')));
    expect(await latestDownloads()).toBeNull();
  });
});

describe('when something happened', () => {
  const now = new Date(2026, 11, 24, 12, 0);
  it.each([
    [new Date(2026, 11, 24, 11, 59, 50), 'ahora mismo'],
    [new Date(2026, 11, 24, 11, 55), 'hace 5 minutos'],
    [new Date(2026, 11, 24, 9, 0), 'hace 3 horas'],
    [new Date(2026, 11, 23, 9, 0), 'ayer'],
    [new Date(2026, 11, 20, 23, 0), 'hace 4 días'],
    [new Date(2026, 11, 1), '1 de diciembre'],
    // A phone with its clock behind.
    [new Date(2026, 11, 24, 12, 30), 'ahora mismo'],
  ])('%s', (date, label) => {
    expect(whenLabel(date, now)).toBe(label);
  });
});

describe('the library in a file', () => {
  /** As the migration 0004 names them. */
  const PLATFORMS: Readonly<Record<string, string>> = {
    physical_board: 'Mesa (físico)', steam: 'Steam', epic: 'Epic Games', hydra: 'Hydra', xbox: 'Xbox',
    nintendo_switch: 'Nintendo Switch', ps5: 'PlayStation 5', ps4: 'PlayStation 4', ps3: 'PlayStation 3',
    android: 'Android', ios: 'iOS', emulator_switch: 'Emulador de Switch', emulator_ps3: 'Emulador de PS3',
    emulator_retro: 'Emulador retro', other: 'Otra',
  };
  const exportOne = (game: Parameters<typeof makeGame>[0], item: Parameters<typeof makeItem>[0]) => {
    const [sheet, copy] = [makeGame(game), makeItem(item)];
    const entries = buildLibraryEntries([copy], new Map([[sheet.id, sheet]]), EMPTY_LIBRARY_FILTERS);
    return parseLibraryFile(libraryToCsv(entries, (id) => PLATFORMS[id] ?? id)).rows[0];
  };

  it.each(Object.keys(PLATFORMS))('comes back with its platform: %s', (platform_id) => {
    expect(exportOne({}, { platform_id })?.platform_id).toBe(platform_id);
  });
  it('comes back with what was written by hand', () => {
    const row = exportOne(
      { title: 'Uno; «dos» "tres"', min_players: 2, max_players: 5, duration_min: 75, weight: 2.4 },
      { edition_language: 'Español', personal_rating: 4, notes: 'Falta un dado\n=y una carta' },
    );
    expect(row).toMatchObject({
      title: 'Uno; «dos» "tres"', min_players: 2, max_players: 5, duration_min: 75, weight: 2.4,
      edition_language: 'Español', personal_rating: 4,
    });
    expect(row?.notes).toContain('Falta un dado');
  });
});

describe('a match half written down', () => {
  const me = { id: ME, name: 'Ana' };
  const fields = fromDraft(null, me, new Date('2026-12-24T12:00:00Z'));

  it('is kept for its owner until it is saved', () => {
    const storage = makeStorage();
    expect(readUnfinished(storage, ME)).toBeNull();
    keepUnfinished(storage, ME, { ...fields, notes: 'Casi' });
    expect(readUnfinished(storage, ME)?.notes).toBe('Casi');
    expect(readUnfinished(storage, uuid(0xb))).toBeNull();
    keepUnfinished(storage, ME, null);
    expect(readUnfinished(storage, ME)).toBeNull();
  });
  it('is ignored when it cannot be read', () => {
    const storage = makeStorage();
    storage.setItem(`gamebox:unfinished-play:${ME}`, '{"game":1}');
    expect(readUnfinished(storage, ME)).toBeNull();
    expect(readUnfinished(brokenStorage, ME)).toBeNull();
    expect(() => keepUnfinished(brokenStorage, ME, fields)).not.toThrow();
  });
  it('brings the points of the score sheet, with whoever won', () => {
    const { players } = fromDraft(
      {
        game: null, groupId: null,
        players: [
          { id: ME, name: 'Ana', isGuest: false, result: { rank: 1, score: 42 } },
          { id: 's1', name: 'Leo', isGuest: true, result: { rank: 2, score: 30 } },
        ],
      },
      me, new Date(),
    );
    expect(players.map(({ profileId, isWinner, rank, score }) => [profileId, isWinner, rank, score])).toEqual([
      [ME, true, 1, 42], [null, false, 2, 30],
    ]);
  });
});

describe('the screen stays on', () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  const stubPage = (request: () => Promise<{ release: () => Promise<void> }>) => {
    const listeners = new Set<() => void>();
    vi.stubGlobal('navigator', { wakeLock: { request } });
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    });
    return listeners;
  };

  it('while it is wanted, also after coming back', async () => {
    const release = vi.fn(async () => undefined);
    const request = vi.fn(async () => ({ release }));
    const listeners = stubPage(request);
    const stop = keepAwake();
    await settle();
    listeners.forEach((listener) => listener());
    await settle();
    expect(request).toHaveBeenCalledTimes(2);
    stop();
    expect(release).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(0);
  });
  it('lets go of a permission that arrives late', async () => {
    const release = vi.fn(async () => undefined);
    stubPage(async () => ({ release }));
    keepAwake()();
    await settle();
    expect(release).toHaveBeenCalledTimes(1);
  });
  it('does nothing where it cannot', async () => {
    vi.stubGlobal('navigator', {});
    expect(() => keepAwake()()).not.toThrow();
    stubPage(async () => { throw new Error('low battery'); });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(() => keepAwake()).not.toThrow();
    await settle();
  });
});
