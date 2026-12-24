import { describe, expect, it } from 'vitest';
import {
  arePlatformsCompatible,
  buildLibraryEntries,
  canReuseGame,
  EMPTY_LIBRARY_FILTERS,
  findSharedCrossplayGroup,
  inferMotivationsFromTags,
  isMature,
  normalizeTitle,
  resolveEffectiveGameSpecs,
  type LibraryFilters,
} from '../src/index.ts';
import { makeGame, makeItem, uuid } from './fixtures.ts';

describe('normalizeTitle', () => {
  // The first three are asserted against the database in 0002_phase1_rls_verify.sql.
  it.each([
    ['  Pokémon™: Édition—Spéciale! ', 'pokemon edition speciale'],
    ['カタン', 'カタン'],
    ['!!!', '!!!'],
    ['Ａzul ② Ñu', 'azul 2 nu'],
  ])('%s', (raw, expected) => {
    expect(normalizeTitle(raw)).toBe(expected);
  });
});

describe('resolveEffectiveGameSpecs', () => {
  const base = { min_players: 3, max_players: 4, duration_min: 60, weight: 2.3 };
  const expansion = { ...base, standalone_playable: false };

  it('keeps the base without expansions and does not mutate it', () => {
    const specs = resolveEffectiveGameSpecs(base, []);
    expect(specs).toEqual(base);
    expect(specs).not.toBe(base);
  });
  it('widens players and takes the longest and heaviest', () => {
    expect(
      resolveEffectiveGameSpecs(base, [
        { ...expansion, min_players: 1, max_players: 6, duration_min: 90, weight: 2 },
        { ...expansion, min_players: 2, max_players: 5, duration_min: 45, weight: 3.1 },
      ]),
    ).toEqual({ min_players: 1, max_players: 6, duration_min: 90, weight: 3.1 });
  });
  it('ignores expansions that are games of their own', () => {
    expect(resolveEffectiveGameSpecs(base, [{ ...expansion, max_players: 9, standalone_playable: true }])).toEqual(base);
  });
  it('treats unknown values as unknown on either side', () => {
    const unknown = { min_players: null, max_players: null, duration_min: null, weight: null };
    expect(resolveEffectiveGameSpecs(base, [{ ...unknown, standalone_playable: false }])).toEqual(base);
    expect(resolveEffectiveGameSpecs(unknown, [expansion])).toEqual(base);
    expect(resolveEffectiveGameSpecs(unknown, [])).toEqual(unknown);
  });
});

describe('cross-play', () => {
  const matrix = [
    { platform_id: 'steam', platform_group_id: 1 },
    { platform_id: 'xbox', platform_group_id: 1 },
    { platform_id: 'epic', platform_group_id: 1 },
    { platform_id: 'ps5', platform_group_id: 2 },
    { platform_id: 'ps4', platform_group_id: 2 },
  ];

  it('is reflexive, symmetric and needs a shared group', () => {
    expect(arePlatformsCompatible([], 'ios', 'ios')).toBe(true);
    expect(arePlatformsCompatible([], 'ios', 'android')).toBe(false);
    expect(arePlatformsCompatible(matrix, 'steam', 'xbox')).toBe(true);
    expect(arePlatformsCompatible(matrix, 'xbox', 'steam')).toBe(true);
    expect(arePlatformsCompatible(matrix, 'steam', 'ps5')).toBe(false);
    expect(arePlatformsCompatible(matrix, 'steam', 'ios')).toBe(false);
  });
  it('finds the group in which everybody owns something', () => {
    expect(findSharedCrossplayGroup(matrix, [['steam', 'ps5'], new Set(['xbox']), ['ios', 'epic']]))
      .toEqual({ groupId: 1, platforms: ['steam', 'xbox', 'epic'] });
    expect(findSharedCrossplayGroup(matrix, [['steam'], ['ps5']])).toBeNull();
  });
  it('accepts everyone on the same unlisted platform', () => {
    expect(findSharedCrossplayGroup(matrix, [['ios'], ['ios']])).toEqual({ groupId: null, platforms: ['ios'] });
    expect(findSharedCrossplayGroup([], [['ios'], ['android']])).toBeNull();
  });
  it('does not count one player twice and prefers the most owned group', () => {
    expect(findSharedCrossplayGroup(matrix, [['steam', 'xbox'], ['ps5']])).toBeNull();
    expect(findSharedCrossplayGroup(matrix, [['ps5', 'steam'], ['ps4', 'xbox', 'epic', 'epic']]))
      .toEqual({ groupId: 1, platforms: ['steam', 'xbox', 'epic'] });
  });
  it('has no answer without players or for a player without platforms', () => {
    expect(findSharedCrossplayGroup(matrix, [])).toBeNull();
    expect(findSharedCrossplayGroup(matrix, [['steam'], []])).toBeNull();
  });
});

describe('inferMotivationsFromTags', () => {
  it('maps BGG and IGDB names', () => {
    expect(inferMotivationsFromTags(['Party Game', 'Bluffing', 'Economic', 'Cooperative Game']))
      .toEqual(['risas_caos', 'estrategia_cerebro', 'cooperativo_equipo', 'deduccion_faroleo']);
    expect(inferMotivationsFromTags(["Hack and slash/Beat 'em up", 'Role-playing (RPG)', 'Real Time Strategy (RTS)']))
      .toEqual(['estrategia_cerebro', 'historia_inmersion', 'reflejos_accion']);
  });
  it('is deterministic, without duplicates, and ignores unknown tags', () => {
    expect(inferMotivationsFromTags(['Filler', 'party', 'Party Game', 'Trains', ''])).toEqual(['risas_caos', 'rapido_filler']);
    expect(inferMotivationsFromTags(['Party Game', 'Filler'])).toEqual(inferMotivationsFromTags(['Filler', 'Party Game']));
    expect(inferMotivationsFromTags([])).toEqual([]);
  });
});

describe('canReuseGame', () => {
  it.each([
    [false, false, true],
    [false, true, true],
    [true, true, true],
    [true, false, false],
  ])('custom %s, mine %s: %s', (is_custom, is_mine, expected) => {
    expect(canReuseGame(makeGame({ is_custom, is_mine }))).toBe(expected);
  });
});

describe('buildLibraryEntries', () => {
  const all: LibraryFilters = EMPTY_LIBRARY_FILTERS;
  const catan = makeGame();
  const seafarers = makeGame({
    id: uuid(2), title: 'Catan: Navegantes', parent_game_id: catan.id, standalone_playable: false, max_players: 6,
  });
  const modpack = makeGame({ id: uuid(3), title: 'Ándara', kind: 'video', parent_game_id: catan.id });
  const doom = makeGame({ id: uuid(4), title: 'Doom', kind: 'video', pegi_rating: 18 });
  const games = new Map([catan, seafarers, modpack, doom].map((game) => [game.id, game]));
  const own = (n: number, game: { id: string }, changes = {}) => makeItem({ id: uuid(100 + n), game_id: game.id, ...changes });
  const items = [
    own(1, doom, { platform_id: 'steam', status: 'playing', subscription_source: 'gamepass' }),
    own(2, seafarers),
    own(3, catan),
    own(4, modpack, { platform_id: 'steam', status: 'installed' }),
  ];
  const titles = (changes: Partial<LibraryFilters>, from = items) =>
    buildLibraryEntries(from, games, { ...all, ...changes }).map((entry) => entry.game.title);

  it('folds expansions into the base game and sorts by title', () => {
    const entries = buildLibraryEntries(items, games, all);
    expect(entries.map((entry) => entry.game.title)).toEqual(['Ándara', 'Catan', 'Doom']);
    expect(entries[1]?.expansions.map(({ game }) => game.title)).toEqual(['Catan: Navegantes']);
    expect(entries[1]?.specs.max_players).toBe(6);
  });
  it('shows an expansion on its own when the base game is missing', () => {
    expect(titles({}, [own(2, seafarers)])).toEqual(['Catan: Navegantes']);
  });
  it('groups several expansions', () => {
    const [entry] = buildLibraryEntries([own(3, catan), own(2, seafarers), own(5, seafarers)], games, all);
    expect(entry?.expansions).toHaveLength(2);
  });
  it.each([
    ['owned_physical', 6],
    ['lent_out', 6],
    ['wishlist', 4],
    ['sold_lost', 4],
  ] as const)('with an expansion in %s the base game reaches %i players', (status, max) => {
    const [entry] = buildLibraryEntries([own(3, catan), own(2, seafarers, { status })], games, all);
    expect(entry?.specs.max_players).toBe(max);
    expect(entry?.expansions).toHaveLength(1);
  });
  it('counts an expansion that is wanted on one platform and owned on another', () => {
    const [entry] = buildLibraryEntries(
      [own(3, catan), own(2, seafarers, { status: 'wishlist' }), own(5, seafarers)], games, all,
    );
    expect(entry?.specs.max_players).toBe(6);
  });
  it('filters, also through the expansions', () => {
    expect(titles({ text: 'NAVEG catan' })).toEqual(['Catan']);
    expect(titles({ text: 'andara' })).toEqual(['Ándara']);
    expect(titles({ text: 'nada' })).toEqual([]);
    expect(titles({ kind: 'board' })).toEqual(['Catan']);
    expect(titles({ platformId: 'steam' })).toEqual(['Ándara', 'Doom']);
    expect(titles({ status: 'installed' })).toEqual(['Ándara']);
    expect(titles({ subscription: 'gamepass' })).toEqual(['Doom']);
  });
  it('also searches the platform and the notes', () => {
    const context = { platformName: (id: string) => (id === 'steam' ? 'Steam' : 'Mesa (físico)') };
    const find = (text: string) =>
      buildLibraryEntries([own(1, doom, { platform_id: 'steam' }), own(3, catan, { notes: 'Falta un dado' })], games, { ...all, text }, context)
        .map(({ game }) => game.title);
    expect(find('fisico')).toEqual(['Catan']);
    expect(find('doom steam')).toEqual(['Doom']);
    expect(find('dado')).toEqual(['Catan']);
  });
  it('fits the table with the expansions that are there', () => {
    expect(titles({ players: 6 })).toEqual(['Catan']);
    expect(titles({ players: 6 }, [own(3, catan)])).toEqual([]);
    expect(titles({ players: 1 }, [own(3, catan)])).toEqual([]);
    expect(titles({ maxDuration: 59 })).toEqual([]);
    expect(titles({ maxDuration: 60 }, [own(3, catan)])).toEqual(['Catan']);
  });
  it('filters by difficulty, by the youngest and by what the game offers', () => {
    const easy = makeGame({ id: uuid(9), title: 'Fácil', weight: 1.5, min_age: 6, motivations: ['risas_caos'] });
    const hard = makeGame({ id: uuid(0xa), title: 'Difícil', weight: 4, min_age: 14, motivations: ['tension_competitiva'] });
    const unknown = makeGame({ id: uuid(0xb), title: 'Sin datos', weight: null, min_age: null, motivations: [] });
    const known = new Map([easy, hard, unknown].map((game) => [game.id, game]));
    const shelf = [easy, hard, unknown].map((game, index) => own(9 + index, game));
    const find = (changes: Partial<LibraryFilters>) =>
      buildLibraryEntries(shelf, known, { ...all, ...changes }).map(({ game }) => game.title);
    expect(find({ maxWeight: 2 })).toEqual(['Fácil']);
    expect(find({ maxWeight: 4 })).toEqual(['Difícil', 'Fácil']);
    expect(find({ youngest: 8 })).toEqual(['Fácil']);
    expect(find({ youngest: 14 })).toEqual(['Difícil', 'Fácil']);
    expect(find({ motivation: 'tension_competitiva' })).toEqual(['Difícil']);
  });
  it('puts the games for more people first, and those that do not say it last', () => {
    const games = [2, null, 8].map((max_players, index) =>
      makeGame({ id: uuid(9 + index), title: `Para ${max_players}`, min_players: null, max_players }),
    );
    const known = new Map(games.map((game) => [game.id, game]));
    const shelf = games.map((game, index) => own(9 + index, game));
    expect(buildLibraryEntries(shelf, known, all, { sort: 'crowd' }).map(({ game }) => game.title)).toEqual([
      'Para 8',
      'Para 2',
      'Para null',
    ]);
  });
  it('leaves out what is unknown when the filter needs it', () => {
    const blank = makeGame({ id: uuid(9), title: 'Sin datos', min_players: null, max_players: null, duration_min: null });
    const from = (changes: Partial<LibraryFilters>) =>
      buildLibraryEntries([own(9, blank)], new Map([[blank.id, blank]]), { ...all, ...changes });
    expect(from({})).toHaveLength(1);
    expect(from({ players: 3 })).toEqual([]);
    expect(from({ maxDuration: 500 })).toEqual([]);
    expect(from({ minRating: 1 })).toEqual([]);
  });
  it('trusts the half that is known about how many can play', () => {
    const upTo4 = makeGame({ id: uuid(9), title: 'Hasta cuatro', min_players: null, max_players: 4 });
    const from3 = makeGame({ id: uuid(0xa), title: 'Desde tres', min_players: 3, max_players: null });
    const known = new Map([upTo4, from3].map((game) => [game.id, game]));
    const withPlayers = (players: number) =>
      buildLibraryEntries([own(9, upTo4), own(0xa, from3)], known, { ...all, players }).map(({ game }) => game.title);
    expect(withPlayers(1)).toEqual(['Hasta cuatro']);
    expect(withPlayers(4)).toEqual(['Desde tres', 'Hasta cuatro']);
    expect(withPlayers(9)).toEqual(['Desde tres']);
  });
  it('keeps the well rated, the known and the ones without matches', () => {
    const mine = [own(1, doom, { personal_rating: 3 }), own(3, catan, { personal_rating: 5, knows_rules: true })];
    expect(titles({ minRating: 4 }, mine)).toEqual(['Catan']);
    expect(titles({ onlyKnownRules: true }, mine)).toEqual(['Catan']);
    const lastPlayed = new Map([[catan.id, 1]]);
    expect(buildLibraryEntries(mine, games, { ...all, onlyUnplayed: true }, { lastPlayed }).map(({ game }) => game.title)).toEqual(['Doom']);
  });
  it.each([
    ['added', ['Doom', 'Catan', 'Ándara']],
    ['shortest', ['Ándara', 'Catan', 'Doom']],
    ['easiest', ['Catan', 'Ándara', 'Doom']],
    ['rating', ['Doom', 'Ándara', 'Catan']],
    ['played', ['Catan', 'Ándara', 'Doom']],
    ['forgotten', ['Catan', 'Ándara', 'Doom']],
    ['crowd', ['Ándara', 'Catan', 'Doom']],
  ] as const)('sorts by %s, with the unknown at the end', (sort, expected) => {
    const quick = { ...modpack, duration_min: 10, weight: null };
    const slow = { ...doom, duration_min: null, weight: null };
    const map = new Map([catan, quick, slow].map((game) => [game.id, game]));
    const mine = [
      own(3, catan, { created_at: '2026-02-01T10:00:00Z' }),
      own(4, quick, { created_at: '2026-01-01T10:00:00Z', personal_rating: 2 }),
      own(1, slow, { created_at: '2026-03-01T10:00:00Z', personal_rating: 4 }),
    ];
    const lastPlayed = new Map([[catan.id, 50]]);
    expect(buildLibraryEntries(mine, map, all, { sort, lastPlayed }).map(({ game }) => game.title)).toEqual(expected);
  });
  it('hides mature games, deleted items and items without a game', () => {
    expect(titles({ hideMature: true })).toEqual(['Ándara', 'Catan']);
    expect(titles({}, [own(1, catan, { deleted_at: '2026-12-21T19:00:00Z' }), own(2, { id: uuid(77) })])).toEqual([]);
    expect(isMature({ pegi_rating: null, min_age: 16 })).toBe(true);
    expect(isMature({ pegi_rating: 12, min_age: null })).toBe(false);
  });
});
