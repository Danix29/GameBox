import 'fake-indexeddb/auto';
import { DEFAULT_RECOMMENDER_FILTERS as DEFAULTS } from '@gamebox/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../src/lib/db.ts';
import { gatherTable, readSavedGame, startLocalGame } from '../src/modules/tinder/local-game.ts';
import { LocalGame } from '../src/modules/tinder/pass-and-play.svelte.ts';
import { TinderSetup } from '../src/modules/tinder/setup.svelte.ts';
import { openPlayForm, takePlayDraft, toPlayedGame } from '../src/lib/play-draft.ts';
import { queuePlay } from '../src/lib/plays-db.ts';
import { loadPools } from '../src/lib/pools.ts';
import { makeItem, ME, uuid } from './fixtures.ts';
import { makeInput } from './play-fixtures.ts';
import { AZUL, CATAN, GAMES, makeView, OTHER, RISK } from './tinder-fixtures.ts';

vi.mock('../src/lib/pools.ts', async (original) => ({
  ...(await original<typeof import('../src/lib/pools.ts')>()),
  // As if there had never been connection.
  loadPools: vi.fn(() => Promise.resolve(new Map())),
  loadOverrides: vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
}));

const SHELF = uuid(0xc);
const guest = (name: string, ageTier: 'adult_18_plus' | 'kid_7_11' = 'adult_18_plus') => ({
  name, ageTier, experienceLevel: 5,
});

let setup: TinderSetup;

beforeEach(async () => {
  await db.games.bulkPut(GAMES);
  await db.user_library_items.bulkPut([
    makeItem({ id: uuid(101), game_id: CATAN }),
    makeItem({ id: uuid(102), game_id: AZUL }),
    makeItem({ id: uuid(103), game_id: RISK, owner_user_id: null, owner_group_id: SHELF }),
  ]);
  setup = new TinderSetup(ME, true);
  setup.addGuest(guest('Berto'));
  setup.toggleProfile(ME);
});
afterEach(async () => {
  await Promise.all([db.games.clear(), db.user_library_items.clear(), db.snapshots.clear()]);
});

async function deal(): Promise<LocalGame> {
  await startLocalGame(setup);
  const saved = await readSavedGame();
  if (!saved) throw new Error('nothing was saved');
  const { candidates } = await gatherTable(saved.libraries, saved.participants.map(({ id }) => id), ME);
  return new LocalGame(saved, candidates);
}
const titles = (game: LocalGame) => game.remaining.map((card) => card.game.title).toSorted();

describe('a game on one phone', () => {
  it('uses only the chosen libraries, without any connection', async () => {
    const mine = await deal();
    mine.play({ type: 'start_turn' });
    expect(titles(mine)).toEqual(['Azul', 'Catan']);
    setup.toggleProfile(ME);
    setup.toggleShelf(SHELF);
    const shelf = await deal();
    shelf.play({ type: 'start_turn' });
    expect(titles(shelf)).toEqual(['Risk']);
    expect(loadPools).toHaveBeenLastCalledWith([]);
  });

  it('passes the phone around and finds the match', async () => {
    const game = await deal();
    expect(game.player?.name).toBe('Yo');
    for (const name of ['Yo', 'Berto']) {
      expect([game.state.phase, game.player?.name]).toEqual(['handoff', name]);
      game.play({ type: 'start_turn' });
      while (game.state.phase === 'swiping') {
        const [card] = game.remaining;
        game.play({ type: 'vote', vote: card?.game.id === CATAN ? 'yes' : 'no' });
      }
    }
    expect(game.winner?.title).toBe('Catan');
    expect(game.isMatch).toBe(true);
  });

  it('goes on where it was after closing the app', async () => {
    const game = await deal();
    game.play({ type: 'start_turn' });
    game.play({ type: 'vote', vote: 'no' });
    await vi.waitFor(async () => {
      expect((await readSavedGame())?.state.lastVotedId).not.toBeNull();
    });
    const saved = await readSavedGame();
    if (!saved) throw new Error('nothing was saved');
    const { candidates } = await gatherTable(saved.libraries, [ME, 'guest'], ME);
    const again = new LocalGame(saved, candidates);
    expect(again.state.phase).toBe('swiping');
    expect(again.remaining).toHaveLength(1);
  });

  it('drops the games that left the library meanwhile', async () => {
    const game = await deal();
    game.play({ type: 'start_turn' });
    const saved = await readSavedGame();
    if (!saved) throw new Error('nothing was saved');
    await db.user_library_items.delete(uuid(101));
    const { candidates } = await gatherTable(saved.libraries, [ME, 'guest'], ME);
    const again = new LocalGame(saved, candidates);
    expect(again.state.phase).toBe('handoff');
    expect(titles(again)).toEqual(['Azul']);
  });

  it('ends in the tiebreak, where the group can relax, rank or choose', async () => {
    setup.toggleShelf(SHELF);
    setup.filter({ maxDurationMin: 60 });
    const game = await deal();
    game.play({ type: 'start_turn' });
    game.play({ type: 'vote', vote: 'superlike' });
    game.play({ type: 'stop' });
    expect(game.state.phase).toBe('tiebreak');
    expect(game.rank(3)[0]).toMatchObject({ points: 2, superlikeCount: 1 });
    const relaxed = game.computeRelaxed();
    expect(relaxed?.added.map((item) => item.game.title)).toEqual(['Risk']);
    if (relaxed) game.relax(relaxed);
    expect(game.state.phase).toBe('handoff');
    game.play({ type: 'stop' });
    game.play({ type: 'choose', gameId: AZUL });
    expect(game.winner?.title).toBe('Azul');
    expect(game.isMatch).toBe(false);
  });

  it('says whose library is missing on this device', async () => {
    const table = await gatherTable({ profileIds: [ME, OTHER], groupIds: [] }, [ME, OTHER], ME);
    expect(table.missingIds).toEqual([OTHER]);
    expect(table.candidates).toHaveLength(2);
  });
});

describe('preparing', () => {
  it('chooses no library on its own, not even after playing before', async () => {
    setup.save();
    await vi.waitFor(async () => expect(await db.snapshots.count()).toBeGreaterThan(0));
    const next = new TinderSetup(ME, true);
    await next.restore();
    expect(next.choices.guests.map(({ name }) => name)).toEqual(['Berto']);
    expect(next.hasGames).toBe(false);
    next.filter({ includeBuiltinParty: true });
    expect(next.hasGames).toBe(true);
  });

  it('asks again about mature games when someone younger joins, and never remembers it', async () => {
    setup.filter({ parentalFilter: false });
    expect(setup.hidesMature).toBe(false);
    setup.addGuest(guest('Peque', 'kid_7_11'));
    expect(setup.hidesMature).toBe(true);
    setup.filter({ parentalFilter: false });
    setup.save();
    await vi.waitFor(async () => {
      const next = new TinderSetup(ME, true);
      await next.restore();
      expect(next.choices.guests).toHaveLength(2);
      expect(next.hidesMature).toBe(true);
    });
  });

  it('sees the age of the people I choose, not only of guests', () => {
    setup.people = [{ id: OTHER, name: 'Sol', isGhost: false }];
    setup.meta = new Map([
      [OTHER, { profile_id: OTHER, age_tier: 'teen_12_15' as const, experience_level: 3 }],
    ]);
    setup.filter({ parentalFilter: false });
    setup.togglePerson(OTHER);
    expect(setup.hidesMature).toBe(true);
    expect(setup.listPlayers(setup.people).map(({ name }) => name)).toEqual(['Yo', 'Sol', 'Berto']);
  });

  it('sends the room only what was chosen', () => {
    const room = new TinderSetup(ME, false);
    room.toggleShelf(SHELF);
    room.filter({ maxDurationMin: 60 });
    room.addGuest(guest('Berto'));
    expect(room.toRoom('async', Date.UTC(2026, 11, 22))).toEqual({
      mode: 'async',
      groupId: null,
      closesAt: new Date('2026-12-25T00:00:00Z'),
      libraryProfileIds: [],
      libraryGroupIds: [SHELF],
      filters: { maxDurationMin: 60 },
      thresholdPct: 100,
      vetoes: 1,
      guests: [{ name: 'Berto', age_tier: 'adult_18_plus', experience_level: 5 }],
    });
    expect(room.toRoom('live').closesAt).toBeNull();
  });

  it('edits a room without losing anything', () => {
    const view = makeView(
      { active_filters: { maxDurationMin: 45, parentalFilter: true }, match_threshold_pct: 75, vetoes_per_player: 2 },
      { libraries: { profile_ids: [ME], group_ids: [SHELF] } },
    );
    const room = new TinderSetup(ME, false);
    room.edit(view);
    expect(room.choices.filters).toEqual({ ...DEFAULTS, maxDurationMin: 45, parentalFilter: true });
    expect(room.toSettings()).toMatchObject({
      libraryProfileIds: [ME],
      libraryGroupIds: [SHELF],
      filters: view.room.active_filters,
      thresholdPct: 75,
      vetoes: 2,
      guests: [],
    });
  });
});

describe('what has been played before', () => {
  it('a match still to be sent already sends its game to the end of the deck', async () => {
    setup.toggleShelf(SHELF);
    const order = async () => {
      await startLocalGame(setup);
      return (await readSavedGame())?.state.deckIds ?? [];
    };
    const [first] = await order();
    if (!first) throw new Error('there are no cards');
    const payload = makeInput({ game_id: first, played_at: new Date().toISOString() });
    await queuePlay(db, { payload, game: null, names: {} });
    const after = await order();
    expect(after[0]).not.toBe(first);
    await db.sync_outbox.clear();
  });
});

describe('writing down the match from another section', () => {
  it('hands over the game and the people once', async () => {
    const [game] = GAMES;
    if (!game) throw new Error('no games');
    vi.stubGlobal('location', { hash: '' });
    const players = [{ id: ME, name: 'Ana', isGuest: false }];
    await openPlayForm({ game: toPlayedGame(game), players });
    expect(location.hash).toBe('#/partidas?ver=nueva');
    expect(await takePlayDraft()).toMatchObject({ game: { id: game.id }, players, groupId: null });
    expect(await takePlayDraft()).toBeNull();
    vi.unstubAllGlobals();
  });
});
