import { describe, expect, it } from 'vitest';
import {
  ageTierFromBirthYear,
  buildRecommenderCandidates,
  DEFAULT_RECOMMENDER_FILTERS,
  findSharedCrossplayGroup,
  findWidestCrossplayGroup,
  hasMinor,
  isHeld,
  isPlayableNow,
  LIBRARY_STATUSES,
  recommendGames,
  RECOMMENDER_POINTS,
  recommenderFiltersSchema,
  recommenderParticipantSchema,
  recommenderPoolSchema,
  type Game,
  type GamePlaySummary,
  type LibraryItem,
  type RecommenderCandidate,
  type RecommenderFilters,
  type RecommenderParticipant,
} from '../src/index.ts';
import { GROUP, makeCandidate, makeGame, makeItem, makeParticipant, ME, uuid } from './fixtures.ts';

const NOW = new Date('2026-12-21T20:00:00Z');
const BRUNO = uuid(0xc);
const CARLA = uuid(0xd);
const ago = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString();

const recommend = (
  candidates: RecommenderCandidate | RecommenderCandidate[],
  filters: Partial<RecommenderFilters> = {},
  participants: RecommenderParticipant[] = [],
) =>
  recommendGames(
    [candidates].flat(),
    participants,
    { ...DEFAULT_RECOMMENDER_FILTERS, ...filters },
    NOW,
  );
/** The only result, or undefined when a filter left it out. */
const one = (...args: Parameters<typeof recommend>) => recommend(...args)[0];
const codes = (result: ReturnType<typeof one>) => ({
  reasons: result?.reasons.map(({ code }) => code) ?? [],
  warnings: result?.warnings.map(({ code }) => code) ?? [],
});
const played = (
  playCount: number,
  avgFunRating: number | null = null,
  lastPlayedAt: string | null = null,
): GamePlaySummary => ({ playCount, avgFunRating, lastPlayedAt });
const copyOf = (owner: string, platform_id: string, changes: Partial<LibraryItem> = {}) =>
  makeItem({
    id: uuid(0x900 + platform_id.length + owner.charCodeAt(35)),
    owner_user_id: owner,
    platform_id,
    ...changes,
  });
const people = (...ids: string[]) =>
  ids.map((id, index) => makeParticipant({ id, name: ['Ana', 'Bruno', 'Carla'][index] ?? 'Otra' }));

describe('schemas', () => {
  it('accepts the default filters and rejects impossible ones', () => {
    expect(recommenderFiltersSchema.parse(DEFAULT_RECOMMENDER_FILTERS)).toEqual(
      DEFAULT_RECOMMENDER_FILTERS,
    );
    for (const wrong of [
      { playerCount: 0 },
      { experienceLevel: 6 },
      { missingCopyPenalty: -1 },
      { motivations: ['x'] },
    ]) {
      expect(
        recommenderFiltersSchema.safeParse({ ...DEFAULT_RECOMMENDER_FILTERS, ...wrong }).success,
      ).toBe(false);
    }
  });
  it('validates participants and what the server sends', () => {
    expect(recommenderParticipantSchema.safeParse(makeParticipant({ age: 9 })).success).toBe(true);
    expect(recommenderParticipantSchema.safeParse(makeParticipant({ name: '' })).success).toBe(
      false,
    );
    const override = {
      group_id: GROUP,
      game_id: uuid(1),
      avg_duration_min: 95,
      avg_weight: 2.5,
      sample_count: 3,
    };
    expect(
      recommenderPoolSchema.parse({
        items: [makeItem()],
        games: [makeGame()],
        crossplay: [],
        overrides: [override],
      }).overrides,
    ).toEqual([override]);
  });
});

describe('availability today', () => {
  it('a lent copy is still held but cannot be played', () => {
    const playable = LIBRARY_STATUSES.filter((status) =>
      isPlayableNow({ status, deleted_at: null }),
    );
    expect(LIBRARY_STATUSES.filter((status) => !playable.includes(status))).toEqual([
      'lent_out',
      'wishlist',
      'sold_lost',
    ]);
    expect(isHeld({ status: 'lent_out' })).toBe(true);
    expect(isPlayableNow({ status: 'installed', deleted_at: ago(1) })).toBe(false);
  });
  it.each(['wishlist', 'sold_lost', 'lent_out'] as const)(
    'leaves out a game that is %s',
    (status) => {
      expect(
        one(makeCandidate({}, { copies: [makeItem({ status })] }), { playerCount: 3 }),
      ).toBeUndefined();
    },
  );
  it('one copy at home is enough even when another is lent', () => {
    const copies = [makeItem({ status: 'lent_out' }), makeItem({ id: uuid(101) })];
    expect(one(makeCandidate({}, { copies }), { playerCount: 3 })).toBeDefined();
  });
  it.each([
    ['owned_physical', true],
    ['lent_out', false],
    ['wishlist', false],
    ['sold_lost', false],
  ] as const)('an expansion that is %s lets six play: %s', (status, plays) => {
    const expansion = makeGame({
      id: uuid(2),
      title: 'Navegantes',
      standalone_playable: false,
      min_players: 5,
      max_players: 6,
      duration_min: 90,
      weight: 2.8,
    });
    const candidate = makeCandidate(
      {},
      { expansions: [{ game: expansion, copies: [makeItem({ status })] }] },
    );
    expect(one(candidate, { playerCount: 6 }) !== undefined).toBe(plays);
    const specs = { min_players: 3, max_players: 4, duration_min: 60, weight: 2.3 };
    expect(one(candidate, { playerCount: 4 })?.specs).toEqual(
      plays ? { ...specs, max_players: 6, duration_min: 90, weight: 2.8 } : specs,
    );
    if (plays) {
      expect(one(candidate, { playerCount: 6 })?.reasons).toContainEqual({
        code: 'expansion',
        message: 'Con las expansiones caben 6',
      });
    }
  });
  it('ignores mature expansions with the parental filter', () => {
    const game = makeGame({
      id: uuid(2),
      standalone_playable: false,
      max_players: 6,
      pegi_rating: 18,
    });
    const candidate = makeCandidate({}, { expansions: [{ game, copies: [makeItem()] }] });
    expect(one(candidate, { playerCount: 6 })).toBeDefined();
    expect(one(candidate, { playerCount: 6, parentalFilter: true })).toBeUndefined();
  });
});

describe('buildRecommenderCandidates', () => {
  it("joins copies, hangs expansions from anybody's base game and drops the orphans", () => {
    const base = makeGame();
    const expansion = makeGame({
      id: uuid(2),
      parent_game_id: base.id,
      standalone_playable: false,
    });
    const orphan = makeGame({
      id: uuid(3),
      parent_game_id: uuid(0x33),
      standalone_playable: false,
    });
    const unknownBase = makeGame({ id: uuid(4), standalone_playable: false });
    const sequel = makeGame({ id: uuid(5), parent_game_id: base.id });
    const games = new Map(
      [base, expansion, orphan, unknownBase, sequel].map((game) => [game.id, game]),
    );
    const items = [
      makeItem({ id: uuid(101), game_id: expansion.id }),
      makeItem({ id: uuid(102), game_id: base.id, owner_user_id: BRUNO }),
      makeItem({ id: uuid(103), game_id: base.id }),
      ...[orphan, unknownBase, sequel].map((game, n) =>
        makeItem({ id: uuid(110 + n), game_id: game.id }),
      ),
      makeItem({ id: uuid(120), game_id: uuid(0x77) }),
    ];
    const matrix = [{ platform_id: 'steam', platform_group_id: 1 }];
    const override = { avg_duration_min: 45, avg_weight: null, sample_count: 2 };
    const candidates = buildRecommenderCandidates({
      items,
      games,
      crossplay: new Map([[base.id, matrix]]),
      overrides: new Map([[base.id, override]]),
      plays: new Map([[base.id, played(1, null, ago(1))]]),
    });
    expect(candidates.map(({ game }) => game.id)).toEqual([base.id, sequel.id]);
    expect(candidates[0]).toMatchObject({
      crossplay: matrix,
      override,
      plays: { playCount: 1, lastPlayedMs: NOW.getTime() - 3_600_000 },
    });
    expect(candidates[0]?.copies).toEqual([items[1], items[2]]);
    expect(candidates[0]?.expansions.map(({ game }) => game.id)).toEqual([expansion.id]);
    expect(
      buildRecommenderCandidates({
        items: [items[2] ?? makeItem()],
        games,
        crossplay: new Map(),
      })[0],
    ).toMatchObject({ crossplay: [], override: null, plays: null });
  });
});

describe('averages of the group', () => {
  const override = { avg_duration_min: 130, avg_weight: 3.4, sample_count: 2 };
  it('count from two samples', () => {
    const result = one(makeCandidate({}, { override }), { playerCount: 3 });
    expect(result?.specs).toMatchObject({ duration_min: 130, weight: 3.4 });
    expect(codes(result).reasons).toContain('group_data');
    expect(
      one(makeCandidate({}, { override }), { playerCount: 3, maxDurationMin: 90 }),
    ).toBeUndefined();
  });
  it('do not count with one', () => {
    const result = one(makeCandidate({}, { override: { ...override, sample_count: 1 } }), {
      playerCount: 3,
      maxDurationMin: 90,
    });
    expect(result?.specs).toMatchObject({ duration_min: 60, weight: 2.3 });
    expect(codes(result).reasons).not.toContain('group_data');
  });
  it('fall back to the official value when they lack one', () => {
    const empty = { avg_duration_min: null, avg_weight: null, sample_count: 5 };
    expect(one(makeCandidate({}, { override: empty }), { playerCount: 3 })?.specs).toMatchObject({
      duration_min: 60,
      weight: 2.3,
    });
  });
});

describe('hard filters', () => {
  it.each([
    [2, false],
    [3, true],
    [4, true],
    [5, false],
  ])('%i players in a game for 3 or 4: %s', (playerCount, fits) => {
    expect(one(makeCandidate(), { playerCount }) !== undefined).toBe(fits);
  });
  it('counts the participants when nobody says how many, and one when there are none', () => {
    expect(one(makeCandidate(), {}, people(ME, BRUNO, CARLA))).toBeDefined();
    expect(one(makeCandidate(), {}, people(ME, BRUNO))).toBeUndefined();
    expect(one(makeCandidate({ min_players: 1 }))).toBeDefined();
  });
  it('says when it does not know how many can play', () => {
    const unknown = { min_players: null, max_players: null };
    expect(one(makeCandidate(unknown), { playerCount: 7 })?.warnings).toContainEqual({
      code: 'unknown_players',
      message: 'No sabemos si caben 7',
      participantIds: [],
      platformIds: [],
    });
    expect(codes(one(makeCandidate(unknown), { playerCount: 1 })).warnings).toEqual([]);
    // Most imported video games have no data: without it, single player means one.
    expect(
      one(makeCandidate({ ...unknown, multiplayer_mode: 'single' }), { playerCount: 2 }),
    ).toBeUndefined();
    expect(
      one(makeCandidate({ ...unknown, multiplayer_mode: 'single' }), { playerCount: 1 }),
    ).toBeDefined();
  });

  const excluded: [string, Partial<Game>, Partial<RecommenderFilters>][] = [
    ['kind', { kind: 'video' }, { kinds: ['board'] }],
    ['utilities by default', { kind: 'utility' }, {}],
    ['time', { duration_min: 61 }, { maxDurationMin: 60 }],
    ['setup', { setup_min: 11 }, { maxSetupMin: 10 }],
    ['table', { table_space: 'large' }, { tableSpace: 'medium' }],
    ['noise', { noise_level: 'talkative' }, { noiseLevel: 'quiet' }],
    ['PEGI 16', { pegi_rating: 16 }, { parentalFilter: true }],
    ['PEGI 18', { pegi_rating: 18 }, { parentalFilter: true }],
  ];
  it.each(excluded)('leaves out by %s', (_, game, filters) => {
    expect(one(makeCandidate(game), { playerCount: 3, ...filters })).toBeUndefined();
  });
  const accepted: typeof excluded = [
    ['any kind', { kind: 'utility' }, { kinds: [] }],
    ['the exact time', { duration_min: 60 }, { maxDurationMin: 60 }],
    ['the exact setup', { setup_min: 10 }, { maxSetupMin: 10 }],
    ['no setup data', { setup_min: null }, { maxSetupMin: 10 }],
    ['the exact table', { table_space: 'medium' }, { tableSpace: 'medium' }],
    ['no table data', { table_space: null }, { tableSpace: 'none' }],
    ['less noise', { noise_level: 'quiet' }, { noiseLevel: 'loud' }],
    ['PEGI 12', { pegi_rating: 12 }, { parentalFilter: true }],
    ['PEGI 16 without the filter', { pegi_rating: 16 }, { parentalFilter: false }],
  ];
  it.each(accepted)('keeps %s', (_, game, filters) => {
    expect(one(makeCandidate(game), { playerCount: 3, ...filters })).toBeDefined();
  });

  it('warns when the time is limited and the duration unknown', () => {
    const result = one(makeCandidate({ duration_min: null }), {
      playerCount: 3,
      maxDurationMin: 60,
    });
    expect(codes(result).warnings).toEqual(['unknown_duration']);
    expect(result?.breakdown.duration).toBe(0);
    expect(codes(one(makeCandidate({ duration_min: null }), { playerCount: 3 })).warnings).toEqual(
      [],
    );
  });

  const sources: [string, Partial<LibraryItem>, Partial<RecommenderFilters>][] = [
    ['subscription status', { status: 'subscription' }, { includeSubscriptions: false }],
    [
      'subscription source',
      { status: 'installed', subscription_source: 'gamepass' },
      { includeSubscriptions: false },
    ],
    ['family status', { status: 'family_shared' }, { includeFamilyShared: false }],
    [
      'family source',
      { status: 'installed', subscription_source: 'steam_family' },
      { includeFamilyShared: false },
    ],
    ['local copy', { status: 'unofficial_local' }, { includeUnofficialLocal: false }],
    ['text', { text_dependency: 'high' }, { maxTextDependency: 'medium' }],
  ];
  it.each(sources)('can leave out by %s', (_, item, filters) => {
    const candidate = makeCandidate({}, { copies: [makeItem(item)] });
    expect(one(candidate, { playerCount: 3 })).toBeDefined();
    expect(one(candidate, { playerCount: 3, ...filters })).toBeUndefined();
    const both = { ...candidate, copies: [makeItem(item), makeItem({ id: uuid(101) })] };
    expect(one(both, { playerCount: 3, ...filters })).toBeDefined();
  });
  it('tells family sharing from subscriptions', () => {
    const family = makeCandidate(
      {},
      { copies: [makeItem({ status: 'family_shared', subscription_source: 'steam_family' })] },
    );
    expect(one(family, { playerCount: 3, includeSubscriptions: false })).toBeDefined();
  });
  it('can ask for someone who knows the rules, whatever happened to their copy', () => {
    expect(one(makeCandidate(), { playerCount: 3, requireKnowsRules: true })).toBeUndefined();
    const copies = [makeItem(), makeItem({ id: uuid(101), status: 'lent_out', knows_rules: true })];
    const result = one(makeCandidate({}, { copies }), { playerCount: 3, requireKnowsRules: true });
    expect(result?.breakdown.knowsRules).toBe(5);
  });
});

describe('copies and cross-play', () => {
  const crossplay = [
    { platform_id: 'steam', platform_group_id: 1 },
    { platform_id: 'xbox', platform_group_id: 1 },
    { platform_id: 'ps5', platform_group_id: 2 },
  ];
  const online = {
    kind: 'video',
    multiplayer_mode: 'online_each_copy',
    min_players: 1,
    max_players: 8,
  } as const;

  it.each(['physical_one_copy', 'local_couch', 'online_remote_play'] as const)(
    '%s needs one copy',
    (multiplayer_mode) => {
      const candidate = makeCandidate({ multiplayer_mode }, { copies: [copyOf(BRUNO, 'steam')] });
      expect(one(candidate, {}, people(ME, BRUNO, CARLA))?.warnings).toEqual([]);
    },
  );
  it('is complete when everyone shares a platform group', () => {
    const copies = [copyOf(ME, 'steam'), copyOf(BRUNO, 'xbox')];
    const result = one(
      makeCandidate(online, { copies, crossplay }),
      { onlyCompleteCopies: true },
      people(ME, BRUNO),
    );
    expect(result?.warnings).toEqual([]);
    expect(result?.breakdown.copies).toBe(0);
  });
  it('names who needs a copy, and on which platforms, when they cannot play together', () => {
    const copies = [copyOf(ME, 'steam'), copyOf(BRUNO, 'xbox'), copyOf(CARLA, 'ps5')];
    const candidate = makeCandidate(online, { copies, crossplay });
    const result = one(candidate, {}, people(ME, BRUNO, CARLA));
    expect(result?.warnings).toEqual([
      {
        code: 'missing_copy',
        message: 'Carla necesita una copia compatible',
        participantIds: [CARLA],
        platformIds: ['steam', 'xbox'],
      },
    ]);
    expect(result?.breakdown.copies).toBe(-10);
    expect(
      one(candidate, { missingCopyPenalty: 3 }, people(ME, BRUNO, CARLA))?.breakdown.copies,
    ).toBe(-3);
    expect(one(candidate, { onlyCompleteCopies: true }, people(ME, BRUNO, CARLA))).toBeUndefined();
  });
  it('uses the plural and ignores people without a library', () => {
    const candidate = makeCandidate(online, { copies: [copyOf(ME, 'steam')], crossplay });
    const guest = makeParticipant({ id: 'guest', name: 'Leo', hasLibrary: false });
    expect(one(candidate, {}, [...people(ME, BRUNO, CARLA), guest])?.warnings[0]?.message).toBe(
      'Bruno y Carla necesitan una copia compatible',
    );
    expect(one(candidate, {}, [...people(ME), guest])?.warnings).toEqual([]);
    expect(one(candidate, {}, [guest, { ...guest, id: 'other' }])?.warnings).toEqual([]);
  });
  it('names the right people in every game of a long list', () => {
    const owners = [[ME], [ME, BRUNO], [ME], [BRUNO, CARLA]];
    const candidates = owners.map((ids, n) =>
      makeCandidate(
        { ...online, id: uuid(n + 1), title: `Juego ${n}` },
        { copies: ids.map((id) => copyOf(id, 'steam')) },
      ),
    );
    expect(
      recommend(candidates, {}, people(ME, BRUNO, CARLA)).map(
        ({ warnings }) => warnings[0]?.message,
      ),
    ).toEqual([
      'Bruno y Carla necesitan una copia compatible',
      'Carla necesita una copia compatible',
      'Bruno y Carla necesitan una copia compatible',
      'Ana necesita una copia compatible',
    ]);
  });
  it('does not give a shelf copy, or one from someone else, to anyone', () => {
    const shelf = makeItem({ owner_user_id: null, owner_group_id: GROUP, platform_id: 'steam' });
    const candidate = makeCandidate(online, { copies: [shelf, copyOf(CARLA, 'steam')], crossplay });
    expect(one(candidate, {}, people(ME, BRUNO))?.warnings[0]).toMatchObject({
      participantIds: [ME, BRUNO],
      platformIds: [],
    });
  });
  it('does not count copies left out by a filter', () => {
    const copies = [copyOf(ME, 'steam'), copyOf(BRUNO, 'steam', { status: 'lent_out' })];
    expect(
      codes(one(makeCandidate(online, { copies, crossplay }), {}, people(ME, BRUNO))).warnings,
    ).toEqual(['missing_copy']);
  });
  it('never asks for copies when playing alone', () => {
    const shelf = makeItem({ owner_user_id: null, owner_group_id: GROUP });
    expect(one(makeCandidate(online, { copies: [shelf] }), {}, people(ME))?.warnings).toEqual([]);
  });
  it('the widest group agrees with the shared one', () => {
    const sets = [['steam', 'ps5'], ['ps5', 'xbox'], ['ps5']];
    expect(findWidestCrossplayGroup(crossplay, sets)).toEqual({
      groupId: 2,
      platforms: ['ps5'],
      players: [0, 1, 2],
    });
    expect(findSharedCrossplayGroup(crossplay, sets)).toEqual({ groupId: 2, platforms: ['ps5'] });
    expect(findWidestCrossplayGroup(crossplay, [['steam'], ['ps5'], ['xbox', 'steam']])).toEqual({
      groupId: 1,
      platforms: ['steam', 'xbox'],
      players: [0, 2],
    });
    expect(findWidestCrossplayGroup(crossplay, [['ps5'], ['steam', 'xbox']])?.players).toEqual([1]);
    expect(findWidestCrossplayGroup(crossplay, [['android'], ['ios']])?.platforms).toEqual([
      'android',
    ]);
    expect(findWidestCrossplayGroup(crossplay, [])).toBeNull();
    expect(findSharedCrossplayGroup(crossplay, [])).toBeNull();
  });
});

describe('age', () => {
  it.each([
    [null, 'unknown'],
    [2025, 'child_under_7'],
    [2019, 'child_under_7'],
    [2018, 'kid_7_11'],
    [2014, 'kid_7_11'],
    [2013, 'teen_12_15'],
    [2010, 'teen_12_15'],
    [2009, 'teen_16_17'],
    [2008, 'teen_16_17'],
    [2007, 'adult_18_plus'],
  ] as const)('born in %s: %s', (year, tier) => {
    expect(ageTierFromBirthYear(year, NOW)).toBe(tier);
  });
  it('knows when a minor plays', () => {
    expect(hasMinor([])).toBe(false);
    expect(hasMinor([makeParticipant(), makeParticipant({ ageTier: 'teen_16_17' })])).toBe(false);
    expect(hasMinor([makeParticipant({ ageTier: 'teen_12_15' })])).toBe(true);
    expect(hasMinor([makeParticipant({ ageTier: 'adult_18_plus', age: 15 })])).toBe(true);
  });
  it('turns the parental filter on by itself, and lets people turn it off', () => {
    const candidate = makeCandidate({ pegi_rating: 16, min_players: 1 });
    const kid = [makeParticipant({ ageTier: 'teen_12_15' })];
    const reach = { showOutOfRange: true };
    expect(one(candidate, reach, kid)).toBeUndefined();
    expect(one(candidate, { ...reach, parentalFilter: false }, kid)).toBeDefined();
    expect(one(candidate, reach, [makeParticipant({ ageTier: 'teen_16_17' })])).toBeDefined();
  });

  const kid = makeParticipant({ id: 'leo', name: 'Leo', ageTier: 'kid_7_11' });
  const adult = makeParticipant({ ageTier: 'adult_18_plus' });
  const age = (
    min_age: number | null,
    changes: Partial<RecommenderFilters> = {},
    group = [kid, adult],
  ) => one(makeCandidate({ min_age, min_players: 1 }), changes, group);

  it('from the youngest to the average', () => {
    // Leo counts as 7 and Ana as 18: average 12.5.
    expect(age(7)).toMatchObject({ warnings: [], breakdown: { age: 0 } });
    expect(age(12)).toMatchObject({
      breakdown: { age: -5 },
      isOutOfRange: false,
      warnings: [
        {
          code: 'age_stretch',
          message: 'A partir de 12 años: un reto para Leo',
          participantIds: ['leo'],
        },
      ],
    });
    expect(age(14)).toMatchObject({ breakdown: { age: -10 }, warnings: [{ code: 'age_stretch' }] });
    expect(age(15)).toBeUndefined();
    expect(age(15, { showOutOfRange: true })).toMatchObject({
      breakdown: { age: -30 },
      isOutOfRange: true,
      warnings: [
        {
          code: 'out_of_range',
          message: 'Fuera de rango: es para mayores de 15 años',
          participantIds: ['leo'],
        },
      ],
    });
  });
  it('uses the exact age of a guest, the strictest rating, and nothing when nobody tells', () => {
    expect(age(10, {}, [{ ...kid, age: 11 }, adult])?.warnings).toEqual([]);
    const rated = makeCandidate({ min_age: 3, pegi_rating: 12, min_players: 1 });
    expect(codes(one(rated, {}, [kid, adult])).warnings).toEqual(['age_stretch']);
    expect(age(18, {}, [makeParticipant()])?.warnings).toEqual([]);
    expect(
      age(12, {}, [kid, adult, makeParticipant({ id: 'x', name: 'Nadie' })])?.warnings[0]
        ?.participantIds,
    ).toEqual(['leo']);
  });
  it('adults can play anything for adults', () => {
    expect(age(21, {}, [adult])?.warnings).toEqual([]);
  });
});

describe('experience', () => {
  const novice = makeParticipant({ id: 'leo', name: 'Leo', experienceLevel: 1 });
  const expert = makeParticipant({ experienceLevel: 4 });
  const level = (
    weight: number | null,
    changes: Partial<RecommenderFilters> = {},
    group = [novice, expert],
  ) => one(makeCandidate({ weight, min_players: 1 }), changes, group);

  it('from the least experienced to the average', () => {
    // Average 2.5.
    expect(level(1)).toMatchObject({ warnings: [], breakdown: { complexity: 0 } });
    expect(level(2.5)).toMatchObject({
      breakdown: { complexity: -5 },
      warnings: [
        {
          code: 'complexity_stretch',
          message: 'Dificultad 2,5 de 5: un reto para Leo',
          participantIds: ['leo'],
        },
      ],
    });
    expect(level(3)).toMatchObject({ breakdown: { complexity: -10 }, isOutOfRange: false });
    expect(level(3.1)).toBeUndefined();
    expect(level(3.1, { showOutOfRange: true })).toMatchObject({
      isOutOfRange: true,
      warnings: [{ code: 'out_of_range', message: 'Fuera de rango: dificultad 3,1 de 5' }],
    });
  });
  it("a level set by hand replaces everyone's", () => {
    expect(level(4, { experienceLevel: 4 })?.warnings).toEqual([]);
    expect(level(4.4, { experienceLevel: 4 })?.warnings).toMatchObject([
      {
        message: 'Dificultad 4,4 de 5: un reto para quien tenga menos experiencia',
        participantIds: [],
      },
    ]);
  });
  it('without data there is nothing to compare', () => {
    expect(level(null)?.warnings).toEqual([]);
    expect(level(5, {}, [makeParticipant()])?.warnings).toEqual([]);
    expect(
      level(2, {}, [novice, expert, makeParticipant({ id: 'x' })])?.warnings[0]?.participantIds,
    ).toEqual(['leo']);
  });
});

describe('novelty', () => {
  const novelty = (plays: GamePlaySummary | null, filters: Partial<RecommenderFilters> = {}) =>
    one(makeCandidate({}, { plays }), { playerCount: 3, ...filters });

  it.each([
    [null, 35],
    [played(0), 35],
    [played(1), 25],
    [played(1, 1), 25],
    [played(2, 2.9), -50],
    [played(9, 1), -50],
    [played(2), 10],
    [played(2, 3), 10],
    [played(5, 4), 16],
    [played(2, 5), 22],
  ])('%j is worth %i', (plays, points) => {
    expect(novelty(plays)?.breakdown.novelty).toBe(points);
  });
  it('explains each step', () => {
    expect(novelty(null)?.reasons).toEqual([
      { code: 'unplayed', message: 'Sin partidas apuntadas' },
    ]);
    expect(codes(novelty(played(1, 1))).reasons).toEqual(['second_chance']);
    expect(novelty(played(2, 2))?.warnings).toMatchObject([
      { code: 'flopped', message: 'No cuajó en el grupo' },
    ]);
    expect(novelty(played(4, 4.25))?.reasons).toEqual([
      { code: 'group_favorite', message: 'Le disteis un 4,3 de 5' },
    ]);
    expect(novelty(played(4))?.reasons).toEqual([]);
  });
  it('gives five more points to rescue the pile of shame, and only to it', () => {
    expect(novelty(null, { pileOfShameMode: true })).toMatchObject({
      breakdown: { novelty: 40 },
      reasons: [{ message: 'Al rescate: sin partidas apuntadas' }],
    });
    expect(novelty(played(1), { pileOfShameMode: true })?.breakdown.novelty).toBe(25);
  });
  it('orders new, second chance, favorites and flops', () => {
    const plays = [played(4, 1), played(3, 3.2), played(1, 1), null, played(3, 5)];
    const candidates = plays.map((summary, n) =>
      makeCandidate({ id: uuid(n + 1) }, { plays: summary }),
    );
    expect(
      recommend(candidates, { playerCount: 3 }).map(
        ({ game }) => plays[parseInt(game.id.slice(-2), 16) - 1],
      ),
    ).toEqual([null, played(1, 1), played(3, 5), played(3, 3.2), played(4, 1)]);
  });

  it.each([
    [0, -25, 'hace unas horas'],
    [-3, -25, 'hace unas horas'],
    [24, -25, 'hace 1 día'],
    [48, -25, 'hace 2 días'],
    [49, -10, 'hace 2 días'],
    [168, -10, 'hace 7 días'],
    [169, 0, null],
  ])('played %i hours ago costs %i', (hours, points, when) => {
    const result = novelty(played(3, 5, ago(hours)));
    expect(result?.breakdown.cooldown).toBe(points);
    expect(result?.warnings.map(({ message }) => message)).toEqual(
      when ? [`Ya lo jugasteis ${when}, ¿por qué no probáis otro?`] : [],
    );
  });
});

describe('context', () => {
  it('rewards the motivations in proportion', () => {
    const candidate = makeCandidate({ motivations: ['risas_caos', 'rapido_filler'] });
    const points = (motivations: RecommenderFilters['motivations']) =>
      one(candidate, { playerCount: 3, motivations })?.breakdown.motivations;
    expect(points([])).toBe(0);
    expect(points(['risas_caos'])).toBe(20);
    expect(points(['risas_caos', 'cozy_relax', 'historia_inmersion'])).toBe(6.7);
    expect(points(['cozy_relax'])).toBe(0);
    expect(
      one(candidate, { playerCount: 3, motivations: ['rapido_filler', 'risas_caos'] })?.reasons[0],
    ).toEqual({ code: 'motivations', message: 'Encaja con: Rápido, Risas y caos' });
  });
  it('rewards the best number of players', () => {
    const candidate = makeCandidate({ min_players: 1, best_players: [1, 4] });
    expect(one(candidate, { playerCount: 4 })).toMatchObject({
      breakdown: { bestPlayers: 10 },
      reasons: [{ message: 'Ideal para 4 jugadores' }, {}],
    });
    expect(one(candidate, { playerCount: 1 })?.reasons[0]?.message).toBe(
      'Ideal para jugar a solas',
    );
    expect(one(candidate, { playerCount: 3 })?.breakdown.bestPlayers).toBe(0);
  });
  it('rewards a duration that fills the time and a quick setup', () => {
    const time = (duration_min: number, maxDurationMin: number | null) =>
      one(makeCandidate({ duration_min }), { playerCount: 3, maxDurationMin });
    expect(time(60, 120)).toMatchObject({
      breakdown: { duration: 7 },
      reasons: [{ code: 'duration_fit' }, {}],
    });
    expect(time(30, 120)?.breakdown.duration).toBe(3.5);
    expect(codes(time(30, 120)).reasons).toEqual(['unplayed']);
    expect(time(60, null)?.breakdown.duration).toBe(0);
    const setup = (setup_min: number) =>
      one(makeCandidate({ setup_min }), { playerCount: 3 })?.breakdown.setup;
    expect([setup(10), setup(11)]).toEqual([3, 0]);
  });
  it('a perfect game is worth exactly 100, and a flop never less than 0', () => {
    const perfect = makeCandidate(
      { motivations: ['cozy_relax'], best_players: [3], setup_min: 5 },
      { copies: [makeItem({ knows_rules: true })] },
    );
    const best = one(perfect, {
      playerCount: 3,
      motivations: ['cozy_relax'],
      maxDurationMin: 60,
      pileOfShameMode: true,
    });
    expect(best?.score).toBe(100);
    const { fit, unplayed, pileOfShame, motivations, bestPlayers, duration, setup, knowsRules } =
      RECOMMENDER_POINTS;
    expect(
      fit + unplayed + pileOfShame + motivations + bestPlayers + duration + setup + knowsRules,
    ).toBe(100);
    expect(one(makeCandidate({}, { plays: played(2, 1, ago(1)) }), { playerCount: 3 })?.score).toBe(
      0,
    );
  });
  it('the score is the sum of its parts', () => {
    const result = one(makeCandidate({ setup_min: 5 }, { plays: played(1) }), { playerCount: 3 });
    expect(Object.values(result?.breakdown ?? {}).reduce((sum, points) => sum + points, 0)).toBe(
      result?.score,
    );
  });
});

describe('order', () => {
  it('breaks ties by plays, title and id, whatever the input order', () => {
    const candidates = [
      makeCandidate({ id: uuid(4), title: 'Abaco', best_players: [3] }, { plays: played(1) }),
      makeCandidate({ id: uuid(3), title: 'Beta' }),
      makeCandidate({ id: uuid(2), title: 'Álamo' }),
      makeCandidate({ id: uuid(1), title: 'Beta' }),
      makeCandidate({ id: uuid(5), title: 'Aaa', weight: 5 }),
    ];
    const group = [makeParticipant({ experienceLevel: 3 })];
    const order = (list: RecommenderCandidate[]) =>
      recommend(list, { playerCount: 3, showOutOfRange: true }, group).map(({ game }) =>
        parseInt(game.id.slice(-1), 16),
      );
    // Two, one and three tie with four at 50 points; five is out of range, so it goes last.
    expect(order(candidates)).toEqual([2, 1, 3, 4, 5]);
    expect(order([...candidates].reverse())).toEqual([2, 1, 3, 4, 5]);
    const twins = [makeCandidate(), makeCandidate()];
    expect(recommend(twins, { playerCount: 3 })).toHaveLength(2);
  });
  it('gives the same answer twice and does not touch its input', () => {
    const candidate = Object.freeze(makeCandidate());
    expect(recommend(candidate, { playerCount: 3 })).toEqual(
      recommend(candidate, { playerCount: 3 }),
    );
    expect(recommend([])).toEqual([]);
  });
});
