import 'fake-indexeddb/auto';
import { DEFAULT_RECOMMENDER_FILTERS, type RecommenderPool } from '@gamebox/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { indexCatalog } from '../src/lib/catalog-index.ts';
import { clearDatabase, db } from '../src/lib/db.ts';
import { toggle } from '../src/lib/players.ts';
import { loadMeta, loadPools, splitPool } from '../src/lib/pools.ts';
import {
  DEFAULT_SETUP,
  listParticipants,
  setupSchema,
  toggleGroup,
} from '../src/modules/recommender/setup.ts';
import { gatherCandidates, playNowHash, savedFiltersSchema, type ShelfSources } from '../src/lib/shelf.ts';
import {
  landingRotation,
  pickIndex,
  seatNames,
  sliceColor,
  TIEBREAK_MAX,
  turnOf,
} from '../src/lib/tiebreak.ts';
import { makeGame, makeItem, ME, uuid } from './fixtures.ts';

const server = vi.hoisted(() => ({
  rpc: vi.fn<(name: string, args: { profile_ids: string[] }) => Promise<unknown>>(),
}));
vi.mock('../src/lib/supabase.ts', () => ({ rpc: server.rpc, supabase: vi.fn(), unwrap: vi.fn() }));

const ANA = uuid(0xa1);
const LEO = uuid(0xa2);
const GROUP = uuid(0xb);
const catan = makeGame();
const azul = makeGame({ id: uuid(2), title: 'Azul' });
const offline = () => Promise.reject(new TypeError('Failed to fetch'));

const pool = (changes: Partial<RecommenderPool> = {}): RecommenderPool => ({
  items: [
    makeItem({ id: uuid(101), owner_user_id: ANA, game_id: catan.id }),
    makeItem({ id: uuid(102), owner_user_id: LEO, game_id: catan.id }),
    makeItem({ id: uuid(103), owner_user_id: LEO, game_id: azul.id }),
  ],
  games: [catan, azul],
  crossplay: [{ game_id: azul.id, platform_id: 'steam', platform_group_id: 1 }],
  overrides: [],
  ...changes,
});

beforeEach(async () => {
  server.rpc.mockReset();
  await clearDatabase(db);
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('libraries of other people', () => {
  it('shares out one answer, and nobody is left without a library', () => {
    const pools = splitPool(pool(), [ANA, LEO, ME]);
    expect(pools.get(ANA)).toMatchObject({
      items: [{ id: uuid(101) }],
      games: [{ id: catan.id }],
      crossplay: [],
    });
    expect(pools.get(LEO)?.games).toHaveLength(2);
    expect(pools.get(LEO)?.crossplay).toHaveLength(1);
    expect(pools.get(ME)).toEqual({ items: [], games: [], crossplay: [] });
  });
  it('ignores shelf copies, which belong to nobody in particular', () => {
    const shelf = makeItem({ owner_user_id: null, owner_group_id: GROUP });
    expect(splitPool(pool({ items: [shelf] }), [ANA]).get(ANA)?.items).toEqual([]);
  });
  it('asks once for everyone and remembers each person for later, in any combination', async () => {
    server.rpc.mockResolvedValueOnce(pool());
    expect([...(await loadPools([ANA, LEO])).keys()]).toEqual([ANA, LEO]);
    expect(server.rpc.mock.calls).toEqual([
      ['get_recommender_pool', { profile_ids: [ANA, LEO], group_ids: [] }],
    ]);
    // Nobody waits for the copies.
    await settle();
    server.rpc.mockImplementation(offline);
    const stored = await loadPools([LEO, ME]);
    expect([...stored.keys()]).toEqual([LEO]);
    expect(stored.get(LEO)?.items).toHaveLength(2);
  });
  it('splits large tables in calls that the server accepts', async () => {
    const ids = Array.from({ length: 60 }, (_, n) => uuid(0x1000 + n));
    server.rpc.mockResolvedValue(pool({ items: [], games: [], crossplay: [] }));
    expect((await loadPools(ids)).size).toBe(60);
    expect(server.rpc.mock.calls.map(([, args]) => args.profile_ids.length)).toEqual([50, 10]);
    server.rpc.mockReset().mockResolvedValue([]);
    await loadMeta(ids);
    expect(server.rpc.mock.calls.map(([, args]) => args.profile_ids.length)).toEqual([50, 10]);
  });
  it('does not hide a refusal of the server or an answer that makes no sense', async () => {
    server.rpc.mockRejectedValueOnce(new Error('invalid_batch'));
    await expect(loadPools([ANA])).rejects.toThrow('invalid_batch');
    server.rpc.mockResolvedValueOnce({ items: 'x' });
    await expect(loadPools([ANA])).rejects.toThrow();
  });
  it('keeps ages and experience for later', async () => {
    const meta = { profile_id: ANA, experience_level: 2, age_tier: 'teen_12_15' };
    server.rpc.mockResolvedValueOnce([meta]);
    expect((await loadMeta([ANA])).get(ANA)).toEqual(meta);
    await settle();
    server.rpc.mockImplementation(offline);
    expect((await loadMeta([ANA])).get(ANA)).toEqual(meta);
    server.rpc.mockClear();
    expect((await loadMeta([])).size).toBe(0);
    expect(server.rpc).not.toHaveBeenCalled();
  });
});

describe('games on the table', () => {
  const gather = (changes: Partial<ShelfSources>) =>
    gatherCandidates({
      mine: [],
      shelves: [],
      catalog: indexCatalog({ games: [catan, azul], crossplay: [], translations: [] }),
      theirs: [],
      overrides: [],
      players: 3,
      plays: new Map(),
      includesBuiltin: false,
      ...changes,
    });
  it('adds the party games of the app only when asked, each with a way to play it', () => {
    expect(gather({})).toEqual([]);
    const candidates = gather({ includesBuiltin: true });
    expect(candidates).toHaveLength(8);
    expect(candidates.map(({ game }) => playNowHash(game))).toContain('#/utilitarios?juego=impostor');
    expect(playNowHash(catan)).toBeNull();
  });

  it('opens filters kept before the party games existed', () => {
    const old: Record<string, unknown> = { ...DEFAULT_RECOMMENDER_FILTERS, maxSetupMin: 5 };
    delete old.includeBuiltinParty;
    expect(savedFiltersSchema.parse(old)).toEqual({ ...DEFAULT_RECOMMENDER_FILTERS, maxSetupMin: 5 });
    expect(savedFiltersSchema.safeParse('x').success).toBe(false);
  });

  const override = {
    group_id: GROUP,
    game_id: catan.id,
    avg_duration_min: 90,
    avg_weight: null,
    sample_count: 2,
  };

  it('joins my copies, the shelves and other people', () => {
    const mine = [makeItem({ game_id: catan.id })];
    const shelves = [
      makeItem({ id: uuid(111), game_id: catan.id, owner_user_id: null, owner_group_id: GROUP }),
    ];
    const theirs = splitPool(pool(), [LEO]).get(LEO);
    const candidates = gather({ mine, shelves, theirs: theirs ? [theirs] : [] });
    expect(candidates.map(({ game, copies }) => [game.title, copies.length])).toEqual([
      ['Catan', 3],
      ['Azul', 1],
    ]);
    expect(candidates[1]?.crossplay).toHaveLength(1);
  });
  it('knows what these people have played', () => {
    const played = { playCount: 1, avgFunRating: 5, lastPlayedAt: '2026-12-20T18:00:00.000Z' };
    const [candidate] = gather({
      mine: [makeItem({ game_id: catan.id })],
      plays: new Map([[catan.id, played]]),
    });
    expect(candidate?.plays).toMatchObject(played);
  });
  it('shows what is only mine when nobody else is looking', () => {
    const mine = [makeItem({ game_id: catan.id, visibility: 'private' })];
    expect(gather({ mine, players: 2 })).toEqual([]);
    expect(gather({ mine, players: 1 })).toHaveLength(1);
  });
  it('leaves out deleted copies and prefers the data of this device', () => {
    expect(gather({ shelves: [makeItem({ deleted_at: '2026-12-21T10:00:00Z' })] })).toEqual([]);
    const theirs = {
      items: [makeItem({ owner_user_id: ANA })],
      games: [{ ...catan, title: 'Viejo' }],
      crossplay: [],
    };
    expect(gather({ theirs: [theirs] })[0]?.game.title).toBe('Catan');
  });
  it('trusts the group that has played the most', () => {
    const rows = [
      override,
      { ...override, sample_count: 7, avg_duration_min: 120 },
      { ...override, sample_count: 3 },
    ];
    expect(gather({ mine: [makeItem()], overrides: rows })[0]?.override?.avg_duration_min).toBe(
      120,
    );
  });
});

describe('who plays', () => {
  const people = [
    { id: ANA, name: 'Ana', isGhost: false },
    { id: LEO, name: 'Leo', isGhost: true },
  ];
  const me = {
    id: ME,
    name: 'Yo',
    ageTier: 'adult_18_plus',
    age: null,
    experienceLevel: 3,
  } as const;
  const known = { ageTier: 'unknown', experienceLevel: null, hasLibrary: false } as const;
  const guest = { id: 'g', name: 'Nico', ageTier: 'kid_7_11', experienceLevel: 1 } as const;

  it('puts me first, then friends and guests, and forgets people who are gone', () => {
    const setup = { ...DEFAULT_SETUP, personIds: [LEO, uuid(0xdead), ANA], guests: [guest] };
    const table = listParticipants(setup, me, people, () => known);
    expect(table.map(({ name, hasLibrary }) => [name, hasLibrary])).toEqual([
      ['Yo', true],
      ['Ana', false],
      ['Leo', false],
      ['Nico', false],
    ]);
    expect(
      listParticipants({ ...setup, includesMe: false }, me, people, () => known)[0]?.name,
    ).toBe('Ana');
    expect(
      listParticipants({ ...setup, usesMine: false }, me, people, () => known)[0]?.hasLibrary,
    ).toBe(false);
  });
  it('selects a whole group and undoes it without touching the rest', () => {
    const start = { ...DEFAULT_SETUP, includesMe: false, personIds: [ANA] };
    const all = toggleGroup(start, [ME, LEO], ME);
    expect(all).toMatchObject({ includesMe: true, personIds: [ANA, LEO] });
    expect(toggleGroup(all, [ME, LEO], ME).personIds).toEqual([ANA]);
    expect(toggleGroup(start, [ANA, LEO, ME], ME).personIds).toEqual([ANA, LEO]);
  });
  it('toggles values and validates what was stored', () => {
    expect(toggle(toggle(['a'], 'b'), 'a')).toEqual(['b']);
    expect(setupSchema.parse(JSON.parse(JSON.stringify(DEFAULT_SETUP)))).toEqual(DEFAULT_SETUP);
    expect(setupSchema.safeParse({ ...DEFAULT_SETUP, extraPlayers: -1 }).success).toBe(false);
  });
});

describe('tiebreak', () => {
  it('gives every option the same chance', () => {
    const draws = [2 ** 32 - 1, 7];
    // 2^32 is not a multiple of 3: the last value is redrawn.
    expect(pickIndex(3, () => draws.shift() ?? 0)).toBe(1);
    const seen = new Set(Array.from({ length: 400 }, () => pickIndex(5)));
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4]);
  });
  it('stops with the pointer inside the chosen slice, always forwards', () => {
    for (let count = 2; count <= TIEBREAK_MAX; count += 1) {
      for (let index = 0; index < count; index += 1) {
        for (const [from, position] of [
          [0, 0.5],
          [1234.5, 0.1],
          [359, 0.9],
        ] as const) {
          const stop = landingRotation(from, index, count, position);
          expect(stop - from).toBeGreaterThanOrEqual(1800);
          expect(stop - from).toBeLessThan(2160);
          const pointer = (((-stop % 360) + 360) % 360) / (360 / count);
          expect(Math.floor(pointer)).toBe(index);
        }
      }
    }
  });
  it('never puts two slices of the same color together', () => {
    for (let count = 2; count <= TIEBREAK_MAX; count += 1) {
      const colors = Array.from({ length: count }, (_, index) => sliceColor(index, count).face);
      colors.forEach((color, index) => {
        expect(color).not.toBe(colors[(index + 1) % count]);
      });
    }
  });
  it('goes around the table, also with people who have no name', () => {
    const seats = seatNames(['Ana', 'Leo'], 3);
    expect(seats).toEqual(['Ana', 'Leo', 'Jugador 3']);
    expect([0, 1, 2, 3].map((turn) => turnOf(seats, turn))).toEqual([
      'Ana',
      'Leo',
      'Jugador 3',
      'Ana',
    ]);
  });
});
