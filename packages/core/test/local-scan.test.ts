import { describe, expect, it } from 'vitest';
import {
  computeLibraryScanDiff,
  detectedLocalGameSchema,
  LIBRARY_STATUSES,
  normalizeTitle,
  readAndroidScan,
  readDesktopScan,
  scanDiffResultSchema,
  type DetectedLocalGame,
  type ScannedLibraryItem,
} from '../src/index.ts';
import { ME, uuid } from './fixtures.ts';

const context = { ownerId: ME };
const detect = (title: string, changes: Partial<DetectedLocalGame> = {}): DetectedLocalGame => ({
  source: 'steam_local',
  platformId: 'steam',
  title,
  normalizedTitle: normalizeTitle(title),
  externalIds: {},
  status: 'installed',
  confidence: 'high',
  ...changes,
});
const own = (n: number, title: string, changes: Partial<ScannedLibraryItem> = {}): ScannedLibraryItem => ({
  id: uuid(n),
  owner_user_id: ME,
  platform_id: 'steam',
  status: 'installed',
  deleted_at: null,
  title,
  normalized_title: normalizeTitle(title),
  external_ids: {},
  ...changes,
});
const ids = (items: readonly { item: ScannedLibraryItem }[]) => items.map(({ item }) => item.id);

describe('computeLibraryScanDiff', () => {
  it('sorts every game into its group and matches its schema', () => {
    const diff = computeLibraryScanDiff(
      [detect('Hades'), detect('Celeste'), detect('Portal')],
      [own(1, 'Hades', { status: 'owned_digital' }), own(2, 'CELESTE™'), own(3, 'Limbo')],
      { ...context, scannedPlatforms: ['steam'] },
    );
    expect(diff.toAdd.map((game) => game.title)).toEqual(['Portal']);
    expect(ids(diff.toMarkInstalled)).toEqual([uuid(1)]);
    expect(ids(diff.unchanged)).toEqual([uuid(2)]);
    expect(diff.possiblyUninstalled.map((item) => item.id)).toEqual([uuid(3)]);
    expect(scanDiffResultSchema.parse(diff)).toEqual(diff);
  });
  it('trusts the id over the name', () => {
    const diff = computeLibraryScanDiff(
      [detect('Counter-Strike 2', { externalIds: { steam_appid: '730' } })],
      [
        own(1, 'Counter-Strike 2', { external_ids: { steam_appid: '10' } }),
        own(2, 'CS:GO', { external_ids: { steam_appid: '730' } }),
      ],
      context,
    );
    expect(ids(diff.unchanged)).toEqual([uuid(2)]);
    expect(diff.toAdd).toEqual([]);
  });
  it('keeps apart two games of one store that share a name', () => {
    const prey = (steam_appid: string) => detect('Prey', { externalIds: { steam_appid } });
    const diff = computeLibraryScanDiff(
      [prey('3970'), prey('480490')],
      [own(1, 'Prey', { external_ids: { steam_appid: '3970' } })],
      context,
    );
    expect(ids(diff.unchanged)).toEqual([uuid(1)]);
    expect(diff.toAdd.map((game) => game.externalIds.steam_appid)).toEqual(['480490']);
  });
  it('matches by name when either side has no comparable id', () => {
    const diff = computeLibraryScanDiff(
      [detect('Hades', { externalIds: { steam_appid: '1145360' } }), detect('Celeste')],
      [own(1, 'Hades', { external_ids: { igdb_id: '5' } }), own(2, 'Celeste', { external_ids: { steam_appid: '504230' } })],
      context,
    );
    expect(ids(diff.unchanged)).toEqual([uuid(1), uuid(2)]);
  });
  it('treats another platform as another copy, even with the same id', () => {
    const diff = computeLibraryScanDiff(
      [detect('Hades', { platformId: 'hydra', externalIds: { steam_appid: '1145360' } })],
      [own(1, 'Hades', { external_ids: { steam_appid: '1145360' } })],
      context,
    );
    expect(diff.toAdd).toHaveLength(1);
  });
  it('counts once what several sources or several discs repeat', () => {
    const disc = detect('Final Fantasy VII', { source: 'emulator_rom', platformId: 'emulator_retro' });
    const diff = computeLibraryScanDiff(
      [
        detect('Hades', { externalIds: { steam_appid: '1145360' } }),
        detect('Hades (Playnite)', { source: 'playnite', externalIds: { steam_appid: '1145360' } }),
        disc, disc,
      ],
      [],
      context,
    );
    expect(diff.toAdd.map((game) => game.title)).toEqual(['Hades', 'Final Fantasy VII']);
  });
  it('lists an item once although two detected games lead to it', () => {
    const diff = computeLibraryScanDiff(
      [detect('CS2', { externalIds: { steam_appid: '730' } }), detect('CS:GO')],
      [own(1, 'CS:GO', { external_ids: { steam_appid: '730' }, status: 'owned_digital' })],
      context,
    );
    expect(ids(diff.toMarkInstalled)).toEqual([uuid(1)]);
    expect(diff.unchanged).toEqual([]);
  });
  it('finds both copies when the library repeats a game', () => {
    const twin = { external_ids: { steam_appid: '730' } };
    const diff = computeLibraryScanDiff(
      [detect('CS2', { externalIds: { steam_appid: '730' } })],
      [own(1, 'CS2', twin), own(2, 'CS2', { ...twin, status: 'wishlist' })],
      { ...context, scannedPlatforms: ['steam'] },
    );
    expect(ids(diff.unchanged)).toEqual([uuid(1), uuid(2)]);
    expect(diff.possiblyUninstalled).toEqual([]);
  });
  it.each(LIBRARY_STATUSES.filter((status) => status !== 'owned_digital'))('never overwrites "%s"', (status) => {
    const diff = computeLibraryScanDiff([detect('Hades')], [own(1, 'Hades', { status })], context);
    expect(diff).toMatchObject({ toAdd: [], toMarkInstalled: [] });
    expect(ids(diff.unchanged)).toEqual([uuid(1)]);
  });
  it('ignores what belongs to other people or to a group, and what was deleted', () => {
    const diff = computeLibraryScanDiff(
      [detect('Hades')],
      [
        own(1, 'Hades', { owner_user_id: uuid(0xf), status: 'owned_digital' }),
        own(2, 'Hades', { owner_user_id: null, status: 'owned_digital' }),
        own(3, 'Hades', { deleted_at: '2026-12-21T19:00:00Z' }),
        own(4, 'Limbo', { owner_user_id: uuid(0xf) }),
      ],
      { ...context, scannedPlatforms: ['steam'] },
    );
    expect(diff.toAdd).toHaveLength(1);
    expect(diff).toMatchObject({ toMarkInstalled: [], unchanged: [], possiblyUninstalled: [] });
  });
  it('only misses installed games on platforms that were read in full', () => {
    const library = [
      own(1, 'Hades'), own(2, 'Limbo', { status: 'completed' }),
      own(3, 'Inside', { platform_id: 'hydra', status: 'unofficial_local' }), own(4, 'Fez', { platform_id: 'epic' }),
    ];
    expect(computeLibraryScanDiff([], library, context).possiblyUninstalled).toEqual([]);
    expect(
      computeLibraryScanDiff([], library, { ...context, scannedPlatforms: ['steam', 'hydra'] })
        .possiblyUninstalled.map((item) => item.id),
    ).toEqual([uuid(1), uuid(3)]);
  });
  it('compares thousands of games at once', () => {
    const many = Array.from({ length: 20_000 }, (_, n) => n + 1);
    const started = Date.now();
    const diff = computeLibraryScanDiff(
      many.map((n) => detect(`Game ${n}`, { externalIds: { steam_appid: String(n) } })),
      many.map((n) => own(n, `Game ${n + 10_000}`)),
      context,
    );
    expect(diff.toAdd).toHaveLength(10_000);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('readAndroidScan', () => {
  const app = { packageName: 'com.supercell.brawlstars', label: ' Brawl Stars ', versionName: '60.1', confidence: 'high' };

  it('turns apps into games', () => {
    const [game] = readAndroidScan({ apps: [app] });
    expect(detectedLocalGameSchema.parse(game)).toEqual({
      source: 'android',
      platformId: 'android',
      title: 'Brawl Stars',
      normalizedTitle: 'brawl stars',
      externalIds: { android_pkg: 'com.supercell.brawlstars' },
      status: 'installed',
      confidence: 'high',
    });
  });
  it('skips strange records and refuses a strange answer', () => {
    expect(readAndroidScan({ apps: [{ ...app, packageName: 'x; drop' }, { ...app, label: ' ' }, null, app] })).toHaveLength(1);
    expect(() => readAndroidScan({ games: [] })).toThrow();
    expect(() => readAndroidScan(null)).toThrow();
  });
});

describe('readDesktopScan', () => {
  const game = {
    platformId: 'steam', title: 'Hades', isFileName: false, steamAppId: '1145360', status: 'installed', confidence: 'high',
  };
  const source = (name: string, changes: object = {}) =>
    ({ source: name, state: 'ok', isPartial: false, games: [game], ...changes });

  it('cleans file names and leaves the other titles alone', () => {
    const { games } = readDesktopScan({
      sources: [source('emulator_rom', {
        games: [
          { ...game, platformId: 'emulator_retro', title: 'Golden Sun (Europe).gba', isFileName: true, steamAppId: null },
          { ...game, title: 'Tetris (Europe)' },
        ],
      })],
    });
    expect(games.map(({ title, externalIds }) => [title, externalIds])).toEqual([
      ['Golden Sun', {}],
      ['Tetris (Europe)', { steam_appid: '1145360' }],
    ]);
  });
  it('drops bad records and counts the rest', () => {
    const scan = readDesktopScan({
      sources: [source('steam_local', { games: [game, { ...game, platformId: 'atari' }, { ...game, title: '  ' }, 7] })],
    });
    expect(scan.sources).toEqual([{ source: 'steam_local', state: 'ok', isPartial: false, count: 1 }]);
  });
  it('shortens a title that no library would accept', () => {
    const { games } = readDesktopScan({ sources: [source('steam_local', { games: [{ ...game, title: 'a'.repeat(300) }] })] });
    expect(games[0]?.title).toHaveLength(200);
  });
  it('only calls complete the stores that were read to the end', () => {
    const scan = readDesktopScan({
      sources: [
        source('steam_local'), source('epic_local', { isPartial: true }), source('hydra', { state: 'in_use', games: [] }),
        source('playnite'), source('emulator_rom'),
      ],
    });
    expect(scan.scannedPlatforms).toEqual(['steam']);
  });
  it('refuses an answer that is not a scan', () => {
    expect(() => readDesktopScan({ sources: [source('android')] })).toThrow();
    expect(() => readDesktopScan(undefined)).toThrow();
  });
});
