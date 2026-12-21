import { describe, expect, it } from 'vitest';
import {
  IMPORT_MAX_CHARS,
  IMPORT_MAX_ROWS,
  ImportError,
  parseCsv,
  parseLibraryFile,
  stripFormulaPrefix,
} from '../src/index.ts';

const one = (content: string) => parseLibraryFile(content).rows[0];
const reason = (content: string) => {
  try {
    parseLibraryFile(content);
  } catch (error) {
    return error instanceof ImportError ? error.reason : 'other';
  }
  return 'none';
};

describe('parseCsv', () => {
  it('reads quotes, line breaks and doubled quotes', () => {
    expect(parseCsv('\ufeffa,b\r\n"1,5","di ""hola""\nadiós"\n\n , \nx')).toEqual([
      ['a', 'b'], ['1,5', 'di "hola"\nadiós'], ['x'],
    ]);
  });
  it('detects the delimiter outside quotes', () => {
    expect(parseCsv('"a,b,c";d\n1;2')).toEqual([['a,b,c', 'd'], ['1', '2']]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('survives an unclosed quote', () => {
    expect(parseCsv('a,b\n1,"2\n3')).toEqual([['a', 'b'], ['1', '2\n3']]);
    expect(parseCsv('')).toEqual([]);
  });
  it('is linear on hostile input', () => {
    const start = Date.now();
    parseCsv(`a\n${'"'.repeat(1_000_000)}`);
    stripFormulaPrefix(`${' '.repeat(1_000_000)}x`);
    expect(Date.now() - start).toBeLessThan(2000);
  });
});

describe('stripFormulaPrefix', () => {
  it.each([
    ['=HYPERLINK("http://evil")', 'HYPERLINK("http://evil")'],
    ["'=1+1", '1+1'],
    ['\t@SUM(A1)', 'SUM(A1)'],
    [' +-=cmd', 'cmd'],
    ['Catan', 'Catan'],
    ["'n Sync", "'n Sync"],
    ['Half-Life', 'Half-Life'],
  ])('%j', (raw, expected) => {
    expect(stripFormulaPrefix(raw)).toBe(expected);
  });
});

describe('Playnite', () => {
  it('reads a CSV export', () => {
    const { rows, skipped } = parseLibraryFile(
      [
        'Name,Source,Platforms,GameId,CompletionStatus,IsInstalled',
        'Portal 2,Steam,PC (Windows),620,Completed,False',
        'Hades,Epic,PC (Windows),Min,Plan to Play,True',
        'Halo,Xbox Game Pass,PC (Windows),x1,Not Played,False',
        'Zelda,Nintendo,Nintendo Switch,z,Playing,0',
        ',Steam,PC,1,,',
        'Sonic,,Sega Mega Drive,,On Hold,',
      ].join('\n'),
    );
    expect(rows.map((row) => [row.title, row.platform_id, row.status, row.subscription_source])).toEqual([
      ['Portal 2', 'steam', 'completed', null],
      ['Hades', 'epic', 'installed', null],
      ['Halo', 'xbox', 'subscription', 'gamepass'],
      ['Zelda', 'nintendo_switch', 'playing', null],
      ['Sonic', 'emulator_retro', 'backlog', null],
    ]);
    expect(rows.map((row) => row.external_ids)).toEqual([{ steam_appid: '620' }, {}, {}, {}, {}]);
    expect(rows.every((row) => row.kind === 'video')).toBe(true);
    expect(skipped).toEqual([5]);
  });
  it('reads a JSON export with objects, lists and nulls', () => {
    expect(
      one(JSON.stringify([
        { Name: 'Portal 2', Source: { Name: 'Steam' }, Platforms: [{ Name: 'PC (Windows)' }, {}], GameId: 620, IsInstalled: true, CompletionStatus: null },
      ])),
    ).toMatchObject({ title: 'Portal 2', platform_id: 'steam', status: 'installed', external_ids: { steam_appid: '620' } });
  });
});

describe('BGG collection download', () => {
  it('reads ownership, players, weight and expansions', () => {
    const { rows } = parseLibraryFile(
      [
        'objectname,objectid,rating,own,prevowned,wishlist,avgweight,minplayers,maxplayers,playingtime,itemtype,comment',
        'CATAN,13,7.5,1,0,0,2.2871,3,4,120,standalone,"Muy, muy bueno"',
        'Seafarers,325,0,1,0,0,2.4,3,4,120,expansion,',
        'Brass,224517,,0,0,1,3.9,2,4,120,standalone,',
        'Risk,181,1,0,1,0,2.1,6,2,0,standalone,',
      ].join('\n'),
    );
    expect(rows[0]).toEqual({
      title: 'CATAN', kind: 'board', platform_id: 'physical_board', status: 'owned_physical',
      subscription_source: null, external_ids: { bgg_id: '13' }, is_expansion: false, min_players: 3,
      max_players: 4, duration_min: 120, weight: 2.29, edition_language: null, personal_rating: 4,
      notes: 'Muy, muy bueno',
    });
    expect(rows[1]).toMatchObject({ is_expansion: true, personal_rating: null });
    expect(rows[2]?.status).toBe('wishlist');
    expect(rows[3]).toMatchObject({ status: 'sold_lost', min_players: null, max_players: null, duration_min: null, personal_rating: 1 });
  });
});

describe('own format', () => {
  it('accepts Spanish headers, semicolons and decimal commas', () => {
    expect(
      one('Título;Tipo;Plataforma;Estado;Complejidad;Idioma;Valoración;Suscripción;IGDB ID\n=Baraja;party;ios;family_shared;1,5;Español;5;steam_family;77'),
    ).toMatchObject({
      title: 'Baraja', kind: 'party', platform_id: 'ios', status: 'family_shared', weight: 1.5,
      edition_language: 'Español', personal_rating: 5, subscription_source: 'steam_family', external_ids: { igdb_id: '77' },
    });
  });
  it('infers sensible values from very little', () => {
    expect(one('Juego\nMus')).toMatchObject({ kind: 'video', platform_id: 'other', status: 'owned_digital' });
    expect(one('Juego,Tipo\nMus,board')).toMatchObject({ platform_id: 'physical_board', status: 'owned_physical' });
    expect(one('Juego,Fuente\nMus,Mesa')).toMatchObject({ kind: 'board', platform_id: 'physical_board' });
    expect(one('Juego,Fuente\nIt Takes Two,Steam Family')).toMatchObject({ status: 'family_shared', platform_id: 'steam' });
  });
  it.each([
    ['PlayStation 5', 'ps5'], ['Sony PlayStation 4', 'ps4'], ['PS3', 'ps3'], ['PlayStation Plus', 'ps5'],
    ['Yuzu', 'emulator_switch'], ['RPCS3', 'emulator_ps3'], ['Hydra', 'hydra'], ['Google Play', 'android'],
  ])('platform %s', (source, platform) => {
    expect(one(`Name,Source\nX,${source}`)?.platform_id).toBe(platform);
  });
  it('understands the names that the app itself shows', () => {
    const statuses = ['Instalado', 'Prestado', 'Lo quiero', 'Vendido o perdido', 'Pendiente de jugar', 'Jugando ahora'];
    const { rows } = parseLibraryFile(`Nombre,Estado\n${statuses.map((status) => `X,${status}`).join('\n')}`);
    expect(rows.map((row) => row.status)).toEqual([
      'installed', 'lent_out', 'wishlist', 'sold_lost', 'backlog', 'playing',
    ]);
  });
  it('understands other words for the same status', () => {
    const { rows } = parseLibraryFile('Name,CompletionStatus\nA,Beaten\nB,Jugando\nC,Pendiente\nD,Abandoned');
    expect(rows.map((row) => row.status)).toEqual(['completed', 'playing', 'backlog', 'owned_digital']);
  });
  it.each([
    ['Juego de mesa', 'board', 'physical_board', 'owned_physical'],
    ['VIDEOJUEGO', 'video', 'other', 'owned_digital'],
    ['fiesta', 'party', 'other', 'owned_digital'],
    ['Utilitario', 'utility', 'other', 'owned_digital'],
    ['Otra cosa', 'video', 'other', 'owned_digital'],
  ])('type %s', (label, kind, platform_id, status) => {
    expect(one(`Nombre,Tipo\nX,${label}`)).toMatchObject({ kind, platform_id, status });
  });
  it('reads a status with or without accents, over what the other columns suggest', () => {
    expect(one('Nombre,Tipo,Estado\nX,Videojuego,Lo tengo en FÍSICO')?.status).toBe('owned_physical');
    expect(one('Nombre,Tipo,Estado\nX,Juego de mesa,lo tengo en digital')?.status).toBe('owned_digital');
    expect(one('Nombre,Fuente,Estado\nX,Familia de Steam,')).toMatchObject({
      status: 'family_shared', subscription_source: 'steam_family', platform_id: 'steam',
    });
  });
  it('keeps the first of two equal columns and tolerates short rows', () => {
    expect(one('Name,Name,Notes\nA')).toMatchObject({ title: 'A', notes: null });
  });
  it('cuts long text', () => {
    expect(one(`Name,Notes\n${'a'.repeat(300)},${'b'.repeat(3000)}`)).toMatchObject({ title: 'a'.repeat(200), notes: 'b'.repeat(2000) });
  });
});

describe('unusable files', () => {
  it('explains what is wrong', () => {
    expect(reason(' \ufeff ')).toBe('empty');
    expect(reason('foo,bar\n1,2')).toBe('no_title_column');
    expect(reason('""')).toBe('no_title_column');
    expect(reason('[oops')).toBe('invalid_json');
    expect(reason('[1]')).toBe('invalid_json');
    expect(reason('a'.repeat(IMPORT_MAX_CHARS + 1))).toBe('too_large');
    expect(reason(`Name\n${'x\n'.repeat(IMPORT_MAX_ROWS + 1)}`)).toBe('too_many_rows');
  });
});
