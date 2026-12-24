import type { TinderProgress, TinderRoomView } from '@gamebox/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../src/modules/tinder/api.ts';
import { listenToRoom, type RoomListener } from '../src/modules/tinder/channel.ts';
import { OnlineRoom } from '../src/modules/tinder/room.svelte.ts';
import {
  AZUL, CATAN, makePool, makeProgress, makeTally, makeView, MY_SEAT, OTHER_SEAT, RISK, ROOM,
} from './tinder-fixtures.ts';

vi.mock('../src/modules/tinder/api.ts');
vi.mock('../src/modules/tinder/channel.ts');

const server = vi.mocked(api);
const offline = () => new TypeError('Failed to fetch');
const refuse = (message: string) => Object.assign(new Error(message), { code: 'P0001' });

let view: TinderRoomView;
let progress: TinderProgress;
let room: OnlineRoom;
let listener: RoomListener | undefined;
const stopListening = vi.fn();
const events = { window: new EventTarget(), document: new EventTarget() };
let close: (() => void) | undefined;

const titles = () => room.remaining.map(({ game }) => game.title);
const settle = () => vi.advanceTimersByTimeAsync(0);
async function open() {
  close = room.open();
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  events.window = new EventTarget();
  events.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('window', events.window);
  vi.stubGlobal('document', events.document);
  view = makeView();
  progress = makeProgress();
  listener = undefined;
  server.getRoom.mockImplementation(() => Promise.resolve(view));
  server.getProgress.mockImplementation(() => Promise.resolve(progress));
  server.getPool.mockImplementation(() => Promise.resolve(makePool()));
  server.castVote.mockResolvedValue({ status: 'swiping', matched_game_id: null, vetoes_left: 1 });
  vi.mocked(listenToRoom).mockImplementation((_, __, given) => {
    listener = given;
    return stopListening;
  });
  room = new OnlineRoom(ROOM);
});

afterEach(() => {
  close?.();
  close = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('keeping up with the room', () => {
  it('shows the deck in the order everyone shares and listens with my seat', async () => {
    view = makeView({ deck_game_ids: [AZUL, CATAN] });
    await open();
    expect(titles()).toEqual(['Azul', 'Catan']);
    expect(listenToRoom).toHaveBeenCalledWith(ROOM, MY_SEAT, expect.anything());
  });

  it('starts listening later if the first reading had no connection', async () => {
    server.getRoom.mockRejectedValueOnce(offline());
    await open();
    expect(room.error).toContain('conexión');
    expect(listenToRoom).not.toHaveBeenCalled();
    events.window.dispatchEvent(new Event('online'));
    await settle();
    expect(listenToRoom).toHaveBeenCalledOnce();
    expect(room.error).toBe('');
  });

  it('closes the channel, the listeners and the timers', async () => {
    await open();
    close?.();
    expect(stopListening).toHaveBeenCalledOnce();
    server.getRoom.mockClear();
    events.window.dispatchEvent(new Event('online'));
    events.document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.getRoom).not.toHaveBeenCalled();
  });

  it('never opens the channel if the screen closed while reading', async () => {
    room.open()();
    await settle();
    expect(listenToRoom).not.toHaveBeenCalled();
  });

  it('sends the votes left after closing, but touches the screen no more', async () => {
    await open();
    room.vote(CATAN, 'yes');
    room.vote(AZUL, 'yes');
    close?.();
    view = makeView({ status: 'tiebreak' });
    await settle();
    expect(server.castVote).toHaveBeenCalledTimes(2);
    expect(room.status).toBe('swiping');
  });

  it('reads again when the channel comes back and polls only while it is down', async () => {
    await open();
    listener?.onconnection(true);
    await settle();
    expect(server.getRoom).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(server.getRoom).toHaveBeenCalledTimes(2);
    listener?.onconnection(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(server.getRoom).toHaveBeenCalledTimes(3);
  });

  it('counts votes even when they never stop coming', async () => {
    await open();
    progress = makeProgress({ games: [makeTally(CATAN, { voted_count: 1 })] });
    for (let index = 0; index < 8; index += 1) {
      listener?.onprogress();
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(room.votedCount(CATAN)).toBe(1);
    // The first one, and then one for every two votes.
    expect(server.getProgress.mock.calls.length).toBeLessThanOrEqual(6);
  });

  it('takes a card away as soon as someone else vetoes it', async () => {
    await open();
    progress = makeProgress({ games: [makeTally(CATAN, { vetoed: true })] });
    listener?.onprogress();
    await vi.advanceTimersByTimeAsync(200);
    expect(titles()).toEqual(['Azul']);
  });

  it('changes the deck and says why when the group changes the filters', async () => {
    await open();
    view = makeView({ active_filters: { maxDurationMin: 45 }, deck_version: 2, deck_game_ids: [AZUL] });
    progress = makeProgress({ deck_version: 2 });
    listener?.onroom();
    await settle();
    expect(titles()).toEqual(['Azul']);
    expect(room.notice).toBe('Filtros nuevos: Hasta 45 min de partida.');
    expect(server.getPool).toHaveBeenCalledTimes(2);
  });

  it('says that the room is gone', async () => {
    server.getRoom.mockRejectedValue(refuse('room_not_found'));
    await open();
    expect(room.isGone).toBe(true);
  });
});

describe('the deck of the room', () => {
  it('is built by whoever arrives first', async () => {
    view = makeView({ deck_ready: false, deck_game_ids: [], active_filters: { maxDurationMin: 60 } });
    server.publishDeck.mockImplementation((_, __, ids) => {
      view = makeView({ deck_game_ids: ids });
      return Promise.resolve();
    });
    await open();
    expect(server.publishDeck).toHaveBeenCalledOnce();
    // Risk takes four hours.
    expect(server.publishDeck.mock.calls[0]?.[2].toSorted()).toEqual([CATAN, AZUL].toSorted());
    expect(room.isPreparing).toBe(false);
  });

  it('is not an error to arrive second', async () => {
    view = makeView({ deck_ready: false, deck_game_ids: [] });
    server.publishDeck.mockImplementation(() => {
      view = makeView({ deck_version: 2 });
      return Promise.reject(refuse('deck_outdated'));
    });
    await open();
    expect(room.error).toBe('');
    expect(titles()).toEqual(['Catan', 'Azul']);
  });
});

describe('voting', () => {
  it('moves on at once and does not bring the card back with an old reading', async () => {
    await open();
    room.vote(CATAN, 'yes');
    expect(titles()).toEqual(['Azul']);
    await settle();
    // The view was read before the vote and does not have it.
    room.resync();
    await settle();
    expect(titles()).toEqual(['Azul']);
    expect(server.castVote).toHaveBeenCalledExactlyOnceWith(ROOM, CATAN, 'yes');
  });

  // The deck and its scores are worked out from the view.
  it('leaves the view as it is with every vote and when the room is the same', async () => {
    await open();
    const before = room.view;
    room.vote(CATAN, 'yes');
    await settle();
    expect(room.view).toBe(before);
    view = structuredClone(view);
    room.resync();
    await settle();
    expect(room.view).toBe(before);
    view = makeView({ deck_version: 2 });
    room.resync();
    await settle();
    expect(room.view).toBe(view);
  });

  it('keeps the votes without connection and sends them in order when it is back', async () => {
    await open();
    server.castVote.mockRejectedValueOnce(offline());
    room.vote(CATAN, 'no');
    room.vote(AZUL, 'yes');
    await settle();
    expect(room.pendingVotes).toBe(2);
    expect(titles()).toEqual([]);
    events.window.dispatchEvent(new Event('online'));
    await settle();
    expect(room.pendingVotes).toBe(0);
    expect(server.castVote.mock.calls.slice(1).map(([, game, vote]) => [game, vote])).toEqual([
      [CATAN, 'no'],
      [AZUL, 'yes'],
    ]);
  });

  it('goes on with the rest when one is refused', async () => {
    await open();
    server.castVote.mockRejectedValueOnce(refuse('card_vetoed'));
    progress = makeProgress({ games: [makeTally(CATAN, { vetoed: true })] });
    room.vote(CATAN, 'yes');
    room.vote(AZUL, 'yes');
    await settle();
    expect(server.castVote).toHaveBeenLastCalledWith(ROOM, AZUL, 'yes');
    expect(room.pendingVotes).toBe(0);
    expect(room.notice).toBe('Alguien acaba de vetar ese juego.');
  });

  it('forgets the votes of a deck that changed', async () => {
    await open();
    server.castVote.mockRejectedValueOnce(refuse('deck_outdated'));
    view = makeView({ deck_version: 2, deck_game_ids: [CATAN, RISK] });
    room.vote(CATAN, 'yes');
    room.vote(AZUL, 'yes');
    await settle();
    expect(server.castVote).toHaveBeenCalledOnce();
    expect(titles()).toEqual(['Catan', 'Risk']);
  });

  it('spends the veto at once and never sends one that is not left', async () => {
    await open();
    server.castVote.mockResolvedValue({ status: 'swiping', matched_game_id: null, vetoes_left: 0 });
    room.vote(CATAN, 'veto');
    expect(room.vetoesLeft).toBe(0);
    expect(room.canReopen).toBe(false);
    room.vote(AZUL, 'veto');
    await settle();
    expect(server.castVote).toHaveBeenCalledOnce();
    expect(titles()).toEqual(['Azul']);
  });

  it('lets anyone change their last vote', async () => {
    await open();
    room.vote(CATAN, 'no');
    expect(room.canReopen).toBe(false);
    await settle();
    room.reopen();
    expect(titles()).toEqual(['Catan', 'Azul']);
    room.vote(CATAN, 'superlike');
    await settle();
    expect(titles()).toEqual(['Azul']);
    expect(server.castVote).toHaveBeenLastCalledWith(ROOM, CATAN, 'superlike');
  });
});

describe('the end', () => {
  const finish = (yes_count: number) => {
    view = makeView(
      { status: 'finished', matched_game_id: CATAN },
      { matched_game: makePool().games[0] ?? null },
    );
    progress = makeProgress({
      status: 'finished',
      games: [makeTally(CATAN, { voted_count: 2, yes_count, superlike_count: 0 })],
    });
  };

  it('shows the match right after the vote that made it', async () => {
    await open();
    server.castVote.mockImplementation(() => {
      finish(2);
      return Promise.resolve({ status: 'finished', matched_game_id: CATAN, vetoes_left: 1 });
    });
    room.vote(CATAN, 'yes');
    await settle();
    expect(room.result).toMatchObject({ wanted: 2, isMatch: true, game: { title: 'Catan' } });
  });

  it('does not call a match what the tiebreak chose', async () => {
    finish(1);
    await open();
    expect(room.result).toMatchObject({ wanted: 1, isMatch: false });
  });

  it('ranks what is left without the vetoed games', async () => {
    view = makeView({ status: 'tiebreak', deck_game_ids: [CATAN, AZUL, RISK] });
    progress = makeProgress({
      status: 'tiebreak',
      games: [
        makeTally(CATAN, { yes_count: 1, superlike_count: 0 }),
        makeTally(AZUL, { yes_count: 0, superlike_count: 1 }),
        makeTally(RISK, { yes_count: 1, superlike_count: 1, vetoed: true }),
      ],
    });
    await open();
    expect(room.rank(3).map(({ game }) => game.title)).toEqual(['Azul', 'Catan']);
  });

  it('shows how to relax the filters, never with a vetoed game', async () => {
    view = makeView({ status: 'tiebreak', active_filters: { maxDurationMin: 60 } });
    progress = makeProgress({ status: 'tiebreak' });
    await open();
    expect(room.computeRelaxed()?.added.map(({ game }) => game.title)).toEqual(['Risk']);
    progress = makeProgress({ status: 'tiebreak', games: [makeTally(RISK, { vetoed: true })] });
    await room.refresh();
    expect(room.computeRelaxed()).toBeNull();
  });
});

describe('acting on the room', () => {
  it('proposes with a description made here and shows the result without the channel', async () => {
    await open();
    server.getRoom.mockClear();
    await room.propose({ maxDurationMin: 45 });
    expect(server.proposeFilters).toHaveBeenCalledWith(
      ROOM,
      { maxDurationMin: 45 },
      'Hasta 45 min de partida',
    );
    expect(server.getRoom).toHaveBeenCalledOnce();
  });

  it('lets the button show the error', async () => {
    await open();
    server.startRoom.mockRejectedValue(refuse('not_enough_players'));
    await expect(room.start()).rejects.toThrow('not_enough_players');
  });

  it('leaves with my own seat', async () => {
    await open();
    await room.leave();
    expect(server.removeParticipant).toHaveBeenCalledWith(MY_SEAT);
    await room.remove(OTHER_SEAT);
    expect(server.removeParticipant).toHaveBeenLastCalledWith(OTHER_SEAT);
  });
});
