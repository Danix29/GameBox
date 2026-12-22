import { describe, expect, it } from 'vitest';
import {
  applyFilterPatch,
  buildTinderDeck,
  computeRelaxedFilters,
  DEFAULT_RECOMMENDER_FILTERS,
  evaluateGameVotes,
  evaluateProposalMajority,
  listRoomPlayers,
  majorityNeeded,
  rankTopCandidates,
  recommendGames,
  resolveRoomFilters,
  roomCodeSchema,
  TIEBREAK_ACTIONS,
  tiebreakActionSchema,
  tinderFilterPatchSchema,
  tinderPoolSchema,
  tinderProgressSchema,
  tinderRoomViewSchema,
  type RecommenderCandidate,
  type RecommenderFilters,
  type TinderParticipant,
  type TinderRoom,
  type TinderRoomView,
  type TinderVoteKind,
} from '../src/index.ts';
import { makeCandidate, makeGame, makeItem, makeParticipant, ME, omit, uuid } from './fixtures.ts';

const NOW = new Date('2026-12-22T20:00:00Z');
const BRUNO = uuid(0xc);
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const trio = ['Ana', 'Bruno', 'Carla'].map((name, n) => makeParticipant({ id: uuid(0xa + n), name }));
const withFilters = (changes: Partial<RecommenderFilters> = {}): RecommenderFilters => ({
  ...DEFAULT_RECOMMENDER_FILTERS,
  ...changes,
});
const votes = (...kinds: TinderVoteKind[]) => kinds.map((vote) => ({ vote }));

const makeRoom = (changes: Partial<TinderRoom> = {}): TinderRoom => ({
  id: uuid(0x500),
  code: 'ABCDEFGH23',
  group_id: null,
  mode: 'live',
  status: 'swiping',
  active_filters: {},
  deck_version: 1,
  deck_game_ids: [],
  deck_ready: true,
  match_threshold_pct: 100,
  vetoes_per_player: 1,
  matched_game_id: null,
  expires_at: NOW.toISOString(),
  ...changes,
});
const makeRoomPlayer = (changes: Partial<TinderParticipant> = {}): TinderParticipant => ({
  id: uuid(0x600),
  profile_id: ME,
  name: 'Ana',
  is_host: true,
  age_tier: 'adult_18_plus',
  experience_level: 3,
  joined_at: NOW.toISOString(),
  ...changes,
});
const makeView = (changes: Partial<TinderRoomView> = {}): TinderRoomView => ({
  room: makeRoom(),
  group_name: null,
  my_participant_id: uuid(0x600),
  is_host: true,
  has_minor: false,
  libraries: null,
  participants: [makeRoomPlayer()],
  proposals: [],
  my_votes: [],
  vetoes_left: 1,
  matched_game: null,
  ...changes,
});

describe('schemas', () => {
  it('reads a room and rejects what the server never sends', () => {
    const view = makeView({ matched_game: makeGame() });
    expect(tinderRoomViewSchema.parse(view)).toEqual(view);
    for (const room of [
      { match_threshold_pct: 50 },
      { vetoes_per_player: 3 },
      { status: 'open' },
      { active_filters: { playerCount: 3 } },
    ]) {
      expect(
        tinderRoomViewSchema.safeParse({ ...view, room: { ...view.room, ...room } }).success,
      ).toBe(false);
    }
    expect(TIEBREAK_ACTIONS.map((action) => tiebreakActionSchema.parse(action))).toHaveLength(3);
  });
  it('accepts a code as people type it', () => {
    expect(roomCodeSchema.parse(' abcdefgh23 ')).toBe('ABCDEFGH23');
    for (const wrong of ['ABCDEFGH2', 'ABCDEFGH01', 'ABCDEFGHI2']) {
      expect(roomCodeSchema.safeParse(wrong).success).toBe(false);
    }
  });
  it('a patch has only known filters with valid values', () => {
    expect(tinderFilterPatchSchema.parse({ maxDurationMin: null })).toEqual({ maxDurationMin: null });
    for (const wrong of [{ playerCount: 3 }, { other: 1 }, { maxDurationMin: '60' }]) {
      expect(tinderFilterPatchSchema.safeParse(wrong).success).toBe(false);
    }
  });
  it('a copy from a room is ready for the engine', () => {
    const copy = omit(makeItem({ owner_user_id: null }), ['deleted_at', 'notes']);
    const pool = tinderPoolSchema.parse({ copies: [copy], games: [], crossplay: [], overrides: [] });
    expect(pool.copies).toEqual([
      {
        game_id: uuid(1),
        owner_user_id: null,
        platform_id: 'physical_board',
        status: 'owned_physical',
        subscription_source: null,
        text_dependency: null,
        knows_rules: false,
        deleted_at: null,
      },
    ]);
  });
  it('the progress keeps the votes secret with nulls', () => {
    const game = {
      game_id: uuid(1),
      voted_count: 2,
      vetoed: false,
      matched: false,
      yes_count: null,
      superlike_count: null,
    };
    const progress = {
      status: 'swiping',
      deck_version: 1,
      matched_game_id: null,
      total_participants: 4,
      games: [game],
      people: [{ participant_id: uuid(2), voted_count: 1 }],
    };
    expect(tinderProgressSchema.parse(progress)).toEqual(progress);
  });
});

describe('evaluateGameVotes', () => {
  it('counts and weighs every kind of vote', () => {
    expect(evaluateGameVotes(votes('yes', 'superlike', 'no', 'superlike'), 5, 60)).toEqual({
      votedCount: 4,
      yesCount: 1,
      superlikeCount: 2,
      vetoCount: 0,
      weightedScore: 5,
      isVetoed: false,
      isMatched: true,
    });
    expect(evaluateGameVotes([], 3, 100)).toMatchObject({ votedCount: 0, isMatched: false });
  });
  it.each<[TinderVoteKind[], number, number, boolean]>([
    [['yes', 'yes', 'yes', 'yes'], 4, 100, true],
    [['yes', 'yes', 'yes'], 4, 100, false],
    [['yes', 'yes', 'yes', 'no'], 4, 100, false],
    [['yes', 'yes', 'yes'], 4, 75, true],
    [['yes', 'superlike'], 4, 75, false],
    // 75 % of five is 3.75, so four.
    [['yes', 'yes', 'yes'], 5, 75, false],
    [['yes', 'yes', 'yes', 'yes'], 5, 75, true],
    // More than half of four is three.
    [['yes', 'yes'], 4, 51, false],
    [['yes', 'yes', 'yes'], 4, 51, true],
    [['yes'], 1, 51, true],
    // A super-like weighs double in the ranking, but it is one person.
    [['superlike'], 2, 100, false],
    [[], 0, 100, false],
  ])('%j of %i at %i %% matches: %s', (kinds, total, threshold, matches) => {
    expect(evaluateGameVotes(votes(...kinds), total, threshold).isMatched).toBe(matches);
  });
  it.each([51, 75, 100])('one veto stops a match at %i %%', (threshold) => {
    const evaluation = evaluateGameVotes(votes('yes', 'yes', 'superlike', 'yes', 'veto'), 4, threshold);
    expect(evaluation).toMatchObject({ isVetoed: true, isMatched: false, vetoCount: 1 });
  });
});

describe('rankTopCandidates', () => {
  const tally = (...kinds: TinderVoteKind[]) => evaluateGameVotes(votes(...kinds), 4, 100);
  it('orders by points, super-likes and place in the deck', () => {
    const deck = ['none', 'two-yes', 'super', 'vetoed', 'also-two-yes', 'best'];
    const ranked = new Map([
      ['two-yes', tally('yes', 'yes', 'no')],
      ['also-two-yes', tally('yes', 'yes')],
      ['super', tally('superlike')],
      ['vetoed', tally('superlike', 'superlike', 'superlike', 'veto')],
      ['best', tally('superlike', 'yes')],
    ]);
    const names = (limit?: number) =>
      rankTopCandidates(deck, ranked, limit).map(({ gameId }) => gameId);
    expect(names()).toEqual(['best', 'super', 'two-yes']);
    expect(names(10)).toEqual(['best', 'super', 'two-yes', 'also-two-yes', 'none']);
    expect(rankTopCandidates(deck, ranked, 1)).toEqual([
      { gameId: 'best', weightedScore: 3, yesCount: 1, superlikeCount: 1 },
    ]);
  });
  it('gives fewer when there are fewer', () => {
    expect(rankTopCandidates(['a'], new Map([['a', tally('veto')]]))).toEqual([]);
    expect(rankTopCandidates([], new Map())).toEqual([]);
  });
});

describe('evaluateProposalMajority', () => {
  it.each([
    [2, 0, 4, 'open'],
    [3, 0, 4, 'accepted'],
    [2, 1, 4, 'open'],
    // With two against, three of four are out of reach.
    [1, 2, 4, 'rejected'],
    [2, 1, 3, 'accepted'],
    [1, 1, 3, 'open'],
    [1, 2, 3, 'rejected'],
    [1, 0, 2, 'open'],
    [1, 1, 2, 'rejected'],
    [1, 0, 1, 'accepted'],
  ])('%i for and %i against of %i: %s', (approvals, rejections, total, outcome) => {
    const cast = [
      ...Array.from({ length: approvals }, () => ({ approve: true })),
      ...Array.from({ length: rejections }, () => ({ approve: false })),
    ];
    expect(evaluateProposalMajority(cast, total)).toBe(outcome);
  });
  it('half is never a majority', () => {
    expect([1, 2, 3, 4, 5].map(majorityNeeded)).toEqual([1, 2, 2, 3, 3]);
  });
});

describe('buildTinderDeck', () => {
  it('is the whole recommendation, in order, with the notices apart', () => {
    const candidates = Array.from({ length: 60 }, (_, n) =>
      makeCandidate({ id: uuid(n + 1), title: `Juego ${n}` }),
    );
    candidates.push(
      makeCandidate(
        { id: uuid(0x99), title: 'Reciente', min_age: 13 },
        { plays: { playCount: 1, avgFunRating: 4, lastPlayedAt: daysAgo(3) } },
      ),
    );
    const people = [...trio, makeParticipant({ id: uuid(0x20), name: 'Leo', age: 12 })];
    const deck = buildTinderDeck(candidates, people, withFilters(), NOW);
    expect(deck.map(({ game }) => game.id)).toEqual(
      recommendGames(candidates, people, withFilters(), NOW).map(({ game }) => game.id),
    );
    expect(deck).toHaveLength(61);
    expect(deck[0]).toMatchObject({ cooldownNotice: null, alerts: [] });
    const recent = deck.at(-1);
    expect(recent?.cooldownNotice).toBe('Ya lo jugasteis hace 3 días, ¿por qué no probáis otro?');
    expect(recent?.alerts.map(({ code }) => code)).toEqual(['age_stretch']);
  });
  it('names who lacks a copy', () => {
    const online = makeCandidate({ multiplayer_mode: 'online_each_copy' });
    const [card] = buildTinderDeck([online], trio, withFilters(), NOW);
    expect(card?.alerts).toMatchObject([
      { code: 'missing_copy', message: 'Bruno y Carla necesitan una copia compatible' },
    ]);
  });
});

describe('the people and filters of a room', () => {
  it('merges what the room stores and trusts the server about minors', () => {
    const view = makeView({ room: makeRoom({ active_filters: { maxDurationMin: 60 } }) });
    expect(resolveRoomFilters(view)).toEqual(
      withFilters({ maxDurationMin: 60, parentalFilter: false }),
    );
    expect(resolveRoomFilters({ ...view, has_minor: true }).parentalFilter).toBe(true);
    const consented = makeRoom({ active_filters: { parentalFilter: false } });
    expect(resolveRoomFilters({ ...view, has_minor: true, room: consented }).parentalFilter).toBe(
      false,
    );
  });
  it('rejects a patch out of range', () => {
    expect(() => applyFilterPatch(withFilters(), { maxDurationMin: -1 })).toThrow();
  });
  it('someone whose copies are unknown is not said to lack them', () => {
    const participants = [
      makeRoomPlayer(),
      makeRoomPlayer({ id: uuid(0x601), profile_id: BRUNO, name: 'Bruno', age_tier: 'unknown', experience_level: null }),
      makeRoomPlayer({ id: uuid(0x602), profile_id: null, name: 'Abuela' }),
    ];
    const copies = [makeItem(), makeItem({ owner_user_id: null })];
    expect(listRoomPlayers({ participants }, { copies })).toEqual([
      { id: ME, name: 'Ana', ageTier: 'adult_18_plus', age: null, experienceLevel: 3, hasLibrary: true },
      { id: BRUNO, name: 'Bruno', ageTier: 'unknown', age: null, experienceLevel: null, hasLibrary: false },
      { id: uuid(0x602), name: 'Abuela', ageTier: 'adult_18_plus', age: null, experienceLevel: 3, hasLibrary: false },
    ]);
  });
});

describe('computeRelaxedFilters', () => {
  const known = { copies: [makeItem({ knows_rules: true })] };
  const relax = (
    candidates: RecommenderCandidate[],
    filters: Partial<RecommenderFilters>,
    excluded?: ReadonlySet<string>,
  ) => computeRelaxedFilters(withFilters(filters), candidates, trio, NOW, excluded);
  const ids = (result: ReturnType<typeof relax>) => result?.added.map(({ game }) => game.id);

  it.each<[string, Partial<RecommenderFilters>, RecommenderCandidate, object, string]>([
    [
      'the rules',
      { requireKnowsRules: true },
      makeCandidate(),
      { requireKnowsRules: false },
      'Vale aunque nadie se sepa las reglas',
    ],
    [
      'the setup',
      { maxSetupMin: 5 },
      makeCandidate({ setup_min: 20 }),
      { maxSetupMin: null },
      'Sin límite de tiempo de preparación',
    ],
    [
      'the time',
      { maxDurationMin: 60 },
      makeCandidate({ duration_min: 90 }),
      { maxDurationMin: 90 },
      'Hasta 90 min de partida',
    ],
    [
      'the time, as much as needed',
      { maxDurationMin: 60 },
      makeCandidate({ duration_min: 200 }),
      { maxDurationMin: 210 },
      'Hasta 210 min de partida',
    ],
    [
      'the time, up to the longest that a filter accepts',
      { maxDurationMin: 9_990 },
      makeCandidate({ duration_min: 9_995 }),
      { maxDurationMin: 10_000 },
      'Hasta 10000 min de partida',
    ],
    [
      'the copies',
      { onlyCompleteCopies: true },
      makeCandidate({ multiplayer_mode: 'online_each_copy' }),
      { onlyCompleteCopies: false },
      'También juegos a los que les falta alguna copia',
    ],
  ])('loosens only %s', (_, filters, candidate, patch, step) => {
    // Everything else is on too, and none of it is in the way.
    const all = { maxSetupMin: 60, maxDurationMin: 90, motivations: ['cozy_relax' as const] };
    const result = relax([candidate], { ...all, ...filters });
    expect(result).toMatchObject({ patch, steps: [step] });
    expect(Object.keys(result?.patch ?? {})).toHaveLength(1);
    expect(result?.filters).toEqual(withFilters({ ...all, ...filters, ...patch }));
    expect(ids(result)).toEqual([candidate.game.id]);
  });

  it('stops at the first step that brings something', () => {
    const slow = makeCandidate({ id: uuid(2), setup_min: 30 }, known);
    const long = makeCandidate({ id: uuid(3), duration_min: 90 }, known);
    const result = relax([slow, long], { maxSetupMin: 10, maxDurationMin: 60 });
    expect(result?.patch).toEqual({ maxSetupMin: null });
    expect(ids(result)).toEqual([slow.game.id]);
  });

  it('combines steps when one is not enough', () => {
    const both = makeCandidate({ setup_min: 30, duration_min: 90 });
    const result = relax([both], { requireKnowsRules: true, maxSetupMin: 10, maxDurationMin: 60 });
    expect(result).toMatchObject({
      patch: { requireKnowsRules: false, maxSetupMin: null, maxDurationMin: 90 },
      steps: [
        'Vale aunque nadie se sepa las reglas',
        'Sin límite de tiempo de preparación',
        'Hasta 90 min de partida',
      ],
    });
  });

  it('announces only the games that the final filters let in', () => {
    const slowAndKnown = makeCandidate({ id: uuid(2), setup_min: 30 }, known);
    const slow = makeCandidate({ id: uuid(3), setup_min: 30 });
    const result = relax([slowAndKnown, slow], { requireKnowsRules: true, maxSetupMin: 10 });
    expect(result?.patch).toEqual({ maxSetupMin: null });
    expect(ids(result)).toEqual([slowAndKnown.game.id]);
  });

  it('never touches the parental filter, even when it is the only thing left', () => {
    const adult = makeCandidate({ min_age: 18 });
    const strict = { parentalFilter: true, requireKnowsRules: true, maxDurationMin: 30 };
    expect(relax([adult], strict)).toBeNull();
    const result = relax([adult, makeCandidate({ id: uuid(2) }, known)], strict);
    expect(result?.filters.parentalFilter).toBe(true);
    expect(result?.patch).toEqual({ maxDurationMin: 60 });
    expect(ids(result)).toEqual([uuid(2)]);
  });

  it('gives up when nothing helps', () => {
    expect(relax([makeCandidate()], {})).toBeNull();
    expect(relax([], { requireKnowsRules: true })).toBeNull();
    expect(relax([makeCandidate({ duration_min: 600 })], { maxDurationMin: 60 })).toBeNull();
    expect(relax([makeCandidate({ setup_min: 1 })], { maxDurationMin: 10_000 })).toBeNull();
    // What we already had, or vetoed, is not new.
    expect(relax([makeCandidate({}, known)], { requireKnowsRules: true })).toBeNull();
    expect(relax([makeCandidate()], { requireKnowsRules: true }, new Set([uuid(1)]))).toBeNull();
  });
});
