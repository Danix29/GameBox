import 'fake-indexeddb/auto';
import type { LoggedSession, PlayHistory, PlaySession, PlaySessionInput } from '@gamebox/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDatabase, type GameBoxDatabase } from '../src/lib/db.ts';
import { ensureOwner } from '../src/lib/library-db.ts';
import {
  discardPlay,
  isPendingPlay,
  queuePlay,
  readSessions,
  syncPlays,
  type PlaysRemote,
} from '../src/lib/plays-db.ts';
import { ME, uuid } from './fixtures.ts';
import { EMPTY_ACTIVITY, makeHistory, makeInput, makePlayer, makeSession, OTHER } from './play-fixtures.ts';

const SERVER_ID = uuid(0x801);
const refusal = (message: string, code = 'P0001') => ({ code, message });

/** A server that keeps matches by `client_id`, as the real one does. */
class FakeRemote implements PlaysRemote {
  stored = new Map<string, { id: string; input: PlaySessionInput }>();
  others: PlaySession[] = [];
  since: (string | null)[] = [];
  logs = 0;
  updates = 0;
  unlocked: string[] = [];
  /** Runs after the match is stored: the answer gets lost. */
  onStored: () => Promise<void> = () => Promise.resolve();
  activity = vi.fn(() => Promise.resolve(EMPTY_ACTIVITY));

  async log(input: PlaySessionInput): Promise<LoggedSession> {
    this.logs += 1;
    const known = this.stored.get(input.client_id);
    if (known) return { session_id: known.id, created: false, unlocked: [] };
    const id = this.stored.size === 0 ? SERVER_ID : uuid(0x801 + this.stored.size);
    this.stored.set(input.client_id, { id, input });
    await this.onStored();
    return { session_id: id, created: true, unlocked: this.unlocked };
  }
  update(sessionId: string, input: PlaySessionInput): Promise<unknown> {
    this.updates += 1;
    const known = this.stored.get(input.client_id);
    if (known?.id !== sessionId) return Promise.reject(refusal('session_not_found') as unknown as Error);
    known.input = input;
    return Promise.resolve();
  }
  history(since: string | null): Promise<PlayHistory> {
    this.since.push(since);
    const mine = [...this.stored.values()].map(({ id, input }) =>
      makeSession({
        id,
        client_id: input.client_id,
        duration_actual_min: input.duration_actual_min,
        participants: [makePlayer({ id: uuid(0x901), elo_after: 1016 })],
      }),
    );
    return Promise.resolve(makeHistory([...mine, ...this.others]));
  }
}

let db: GameBoxDatabase;
let remote: FakeRemote;
let count = 0;
const sync = () => syncPlays(db, remote, ME);
const queue = (input = makeInput()) => queuePlay(db, { payload: input, game: null, names: { [ME]: 'Ana' } });

beforeEach(async () => {
  db = createDatabase(`plays-${(count += 1)}`);
  remote = new FakeRemote();
  await ensureOwner(db, ME);
});
afterEach(() => db.delete());

describe('a match written without connection', () => {
  it('shows at once, with names and results', async () => {
    await queue();
    const [session] = await readSessions(db);
    expect(session).toMatchObject({ client_id: uuid(0x700), created_by_profile_id: ME });
    expect(session?.participants.map(({ name, is_winner }) => [name, is_winner])).toEqual([
      ['Ana', true],
      ['Berto', false],
    ]);
  });
  it('counts everyone as winner of a cooperative match that went well', async () => {
    await queue(makeInput({ is_coop: true, coop_won: true }));
    const [session] = await readSessions(db);
    expect(session?.participants.every(({ is_winner }) => is_winner)).toBe(true);
  });
  it('can change or go away before it is sent, and stays a single one', async () => {
    await queue();
    await queue(makeInput({ duration_actual_min: 90 }));
    expect((await readSessions(db)).map(({ duration_actual_min }) => duration_actual_min)).toEqual([90]);
    await discardPlay(db, uuid(0x700));
    expect(await readSessions(db)).toEqual([]);
  });
});

describe('syncing matches', () => {
  it('sends each once and then shows the one of the server', async () => {
    await queue();
    remote.unlocked = [uuid(0x600)];
    expect(await sync()).toEqual({ rejected: [], unlocked: [uuid(0x600)] });
    expect(await db.sync_outbox.count()).toBe(0);
    const sessions = await readSessions(db);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.participants[0]?.elo_after).toBe(1016);
    await sync();
    expect(remote.logs).toBe(1);
  });
  it('does not repeat a match whose answer was lost', async () => {
    await queue();
    remote.onStored = () => Promise.reject(new TypeError('Failed to fetch'));
    await expect(sync()).rejects.toThrow('Failed to fetch');
    expect(await db.sync_outbox.count()).toBe(1);
    await sync();
    expect(remote.stored.size).toBe(1);
    expect(remote.updates).toBe(0);
    expect(await readSessions(db)).toHaveLength(1);
  });
  it('brings up to date a match edited after its answer was lost', async () => {
    await queue();
    remote.onStored = () => Promise.reject(new TypeError('Failed to fetch'));
    await expect(sync()).rejects.toThrow();
    await queue(makeInput({ duration_actual_min: 90 }));
    await sync();
    expect(remote.stored.get(uuid(0x700))?.input.duration_actual_min).toBe(90);
    expect(remote.stored.size).toBe(1);
  });
  it('sends again what is edited while it is on its way', async () => {
    await queue();
    remote.onStored = () => queue(makeInput({ duration_actual_min: 90 }));
    await sync();
    expect(await db.sync_outbox.count()).toBe(1);
    expect((await readSessions(db))[0]?.duration_actual_min).toBe(90);
    await sync();
    expect(remote.stored.get(uuid(0x700))?.input.duration_actual_min).toBe(90);
    expect(await db.sync_outbox.count()).toBe(0);
  });
  it('takes a refused match out and goes on with the rest', async () => {
    await queue();
    await queue(makeInput({ client_id: uuid(0x701) }));
    const log = remote.log.bind(remote);
    remote.log = (input) =>
      input.client_id === uuid(0x700)
        ? Promise.reject(refusal('player_not_available') as unknown as Error)
        : log(input);
    expect((await sync()).rejected).toEqual([{ type: 'play', reason: 'player_not_available' }]);
    expect((await readSessions(db)).map(({ client_id }) => client_id)).toEqual([uuid(0x701)]);
  });
  it.each([
    refusal('too_many_sessions'),
    refusal('canceling statement due to statement timeout', '57014'),
    new Error('Service Unavailable'),
  ])('keeps the match when the refusal is not about it: %o', async (error) => {
    await queue();
    remote.log = () => Promise.reject(error as Error);
    await expect(sync()).rejects.toBe(error);
    expect(await db.sync_outbox.count()).toBe(1);
  });
});

describe('the history on this device', () => {
  it('asks only for news, and for everything once a day', async () => {
    await sync();
    await sync();
    expect(remote.since).toEqual([null, '2026-12-21T19:00:00.000Z']);
    await db.meta.put({ key: 'play_full_at', value: String(Date.now() - 25 * 3_600_000) });
    await sync();
    expect(remote.since.at(-1)).toBeNull();
  });
  it('reads everything again when a match I could see is gone', async () => {
    const gone = makeSession({ id: uuid(0x850) });
    remote.others = [gone];
    await sync();
    remote.history = (since) => {
      remote.since.push(since);
      return Promise.resolve(makeHistory([]));
    };
    await sync();
    expect(remote.since.slice(1)).toEqual(['2026-12-21T19:00:00.000Z', null]);
    expect(await readSessions(db)).toEqual([]);
    expect(await db.session_participants.count()).toBe(0);
  });
  it('replaces the players of a match that changes', async () => {
    const session = makeSession({
      participants: [makePlayer(), makePlayer({ id: uuid(0x902), profile_id: OTHER, name: 'Leo' })],
    });
    remote.others = [session];
    await sync();
    remote.others = [{ ...session, participants: [makePlayer({ id: uuid(0x903) })] }];
    await sync();
    expect((await readSessions(db))[0]?.participants.map(({ id }) => id)).toEqual([uuid(0x903)]);
  });
  it('gives the newest first', async () => {
    remote.others = [
      makeSession({ id: uuid(0x851), played_at: '2026-12-01T10:00:00+02:00' }),
      makeSession({ id: uuid(0x852), played_at: '2026-12-01T09:30:00Z' }),
    ];
    await sync();
    expect((await readSessions(db)).map(({ id }) => id)).toEqual([uuid(0x852), uuid(0x851)]);
  });
  it('writes nothing once someone else owns the device', async () => {
    remote.others = [makeSession()];
    remote.activity.mockImplementation(async () => {
      await db.meta.put({ key: 'owner', value: OTHER });
      return { ...EMPTY_ACTIVITY, unlocked: [{ achievement_id: uuid(5), unlocked_at: '2026-12-20T18:00:00Z', source_session_id: null }] };
    });
    await sync();
    expect(await db.user_achievements.count()).toBe(0);
    expect(await sync()).toEqual({ rejected: [], unlocked: [] });
    expect(remote.since).toHaveLength(1);
  });
});

describe('editing', () => {
  it('does not lose the changes when the match was sent while the form was open', async () => {
    await queue();
    await sync();
    const payload = makeInput({ duration_actual_min: 90 });
    await queuePlay(db, { payload, game: null, names: {} }, true);
    await sync();
    expect(remote.stored.get(uuid(0x700))?.input.duration_actual_min).toBe(90);
    expect(remote.stored.size).toBe(1);
  });
  it('tells the ones still to be sent', async () => {
    await queue();
    expect((await readSessions(db)).map(isPendingPlay)).toEqual([true]);
    await sync();
    expect((await readSessions(db)).map(isPendingPlay)).toEqual([false]);
  });
});
