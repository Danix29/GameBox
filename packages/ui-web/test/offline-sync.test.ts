import 'fake-indexeddb/auto';
import type { HangoutChange } from '@gamebox/core/hangouts/changes';
import { EMPTY_HANGOUTS } from '@gamebox/core/hangouts/changes';
import type { Hangouts } from '@gamebox/core/hangouts/plans';
import { createKnockout, type Tournament } from '@gamebox/core/hangouts/tournament';
import type { PackInput, PartyPack } from '@gamebox/core/party/packs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDatabase, DEVICE_SCOPE, type GameBoxDatabase } from '../src/lib/db.ts';
import { syncHangouts, syncPendingHangouts, type HangoutRemote } from '../src/lib/hangout-sync.ts';
import { ensureOwner } from '../src/lib/library-db.ts';
import { dropPack, storePack, syncPacks, type PackRemote } from '../src/lib/pack-sync.ts';
import { ME, OTHER, uuid } from './fixtures.ts';

const GROUP = uuid(0xb);
const AT = '2026-12-22T10:00:00.000Z';
let db: GameBoxDatabase;
let count = 0;
beforeEach(() => (db = createDatabase(`offline-${(count += 1)}`)));
afterEach(() => db.delete());

const pack = (id: number, title = 'Mío'): PackInput => ({
  id: uuid(id), game_type: 'mimica', title, age_tier: 'family', words: [{ text: 'nadar' }], owner_group_id: null, visibility: 'private',
});
const onServer = (id: number): PartyPack => ({ ...pack(id, 'De la red'), is_mine: false, owner_name: 'Luis', updated_at: AT });

describe('packs of words', () => {
  const makeRemote = (packs: PartyPack[] = []) => ({
    list: vi.fn(() => Promise.resolve(packs)),
    save: vi.fn<PackRemote['save']>(() => Promise.resolve()),
    remove: vi.fn<PackRemote['remove']>(() => Promise.resolve()),
  }) satisfies PackRemote;

  it('sends what was made without connection and brings the rest', async () => {
    await storePack(db, pack(1));
    const remote = makeRemote([{ ...onServer(1), title: 'Mío', is_mine: true }, onServer(2)]);
    expect(await syncPacks(db, remote)).toBeNull();
    expect(remote.save).toHaveBeenCalledExactlyOnceWith(pack(1));
    expect((await db.party_packs.toArray()).map(({ id, state }) => [id, state])).toEqual([[uuid(1), 'synced'], [uuid(2), 'synced']]);
  });

  it('keeps a pack that the server refuses, to correct it', async () => {
    await storePack(db, pack(1));
    const remote = makeRemote();
    const refusal = new Error('invalid_pack');
    remote.save.mockRejectedValueOnce(refusal);
    expect(await syncPacks(db, remote)).toBe(refusal);
    expect(await db.party_packs.get(uuid(1))).toMatchObject({ state: 'to_save' });
  });

  it('does not lose an edit made while the previous one travelled', async () => {
    await storePack(db, pack(1));
    const remote = makeRemote([{ ...onServer(1), title: 'Vieja' }]);
    remote.save.mockImplementationOnce(async () => {
      await db.party_packs.update(uuid(1), { title: 'Nueva', updated_at: '2030-01-01T00:00:00.000Z' });
    });
    await syncPacks(db, remote);
    expect(await db.party_packs.get(uuid(1))).toMatchObject({ title: 'Nueva', state: 'to_save' });
  });

  it('deletes at once without an account and through the server with one', async () => {
    await storePack(db, pack(1));
    await dropPack(db, uuid(1), false);
    expect(await db.party_packs.count()).toBe(0);
    await storePack(db, pack(2));
    await dropPack(db, uuid(2), true);
    const remote = makeRemote();
    await syncPacks(db, remote);
    expect(remote.remove).toHaveBeenCalledWith(uuid(2));
    expect(await db.party_packs.count()).toBe(0);
  });

  it('stops without connection and changes nothing', async () => {
    await storePack(db, pack(1));
    const remote = makeRemote();
    remote.save.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(syncPacks(db, remote)).rejects.toThrow('Failed to fetch');
    expect(remote.list).not.toHaveBeenCalled();
    expect(await db.party_packs.get(uuid(1))).toMatchObject({ state: 'to_save' });
  });
});

describe('hangouts of a group', () => {
  const bracket = createKnockout([{ profile_id: null, name: 'Ana' }, { profile_id: null, name: 'Luis' }]);
  if (!bracket) throw new Error('No bracket');
  const tournament: Tournament = { id: uuid(9), title: 'Copa', bracket };
  const list = (id: number): HangoutChange => ({ type: 'list', data: { id: uuid(id), title: 'Cena' } });
  const add = (change: HangoutChange, scope = GROUP) => db.hangout_outbox.add({ scope, change, at: AT });
  const serverHas = (updated_at: string): Hangouts => ({
    ...EMPTY_HANGOUTS,
    tournaments: [{ ...tournament, created_by: ME, can_manage: true, created_at: AT, updated_at }],
  });
  const makeRemote = () => ({
    get: vi.fn<HangoutRemote['get']>(() => Promise.resolve(EMPTY_HANGOUTS)),
    push: vi.fn<HangoutRemote['push']>((scope, changes) =>
      Promise.resolve(changes.map(() => ({ status: 'ok' as const, reason: null, scope }))),
    ),
  }) satisfies HangoutRemote;

  it('sends the queue in order and in batches, then keeps what the server says', async () => {
    for (let index = 0; index < 201; index += 1) await add(list(100 + index));
    const remote = makeRemote();
    expect(await syncHangouts(db, GROUP, remote)).toBe('');
    expect(remote.push.mock.calls.map(([, changes]) => changes.length)).toEqual([200, 1]);
    expect(remote.push.mock.calls[0]?.[1][0]).toEqual(list(100));
    expect(await db.hangout_outbox.count()).toBe(0);
    expect(await db.hangouts.get(GROUP)).toEqual({ scope: GROUP, value: EMPTY_HANGOUTS });
  });

  it('says why something was refused and does not insist', async () => {
    await add(list(1));
    const remote = makeRemote();
    remote.push.mockResolvedValueOnce([{ status: 'rejected', reason: 'too_many_hangouts' }]);
    expect(await syncHangouts(db, GROUP, remote)).toBe('too_many_hangouts');
    expect(await db.hangout_outbox.count()).toBe(0);
  });

  it('puts a result written meanwhile on top of the one that has just arrived', async () => {
    await add({ type: 'tournament', data: tournament, base: 'old' });
    const remote = makeRemote();
    remote.get.mockResolvedValue(serverHas('new'));
    remote.push.mockImplementationOnce(async () => {
      await add({ type: 'tournament', data: { ...tournament, title: 'Copa 2' }, base: 'old' });
      return [{ status: 'ok', reason: null }];
    });
    await syncHangouts(db, GROUP, remote);
    expect(remote.push).toHaveBeenLastCalledWith(GROUP, [expect.objectContaining({ base: 'new' })]);
    expect(await db.hangout_outbox.count()).toBe(0);
  });

  it('forgets a group that I am no longer in', async () => {
    await add(list(1));
    await db.hangouts.put({ scope: GROUP, value: EMPTY_HANGOUTS });
    const remote = makeRemote();
    remote.push.mockRejectedValueOnce(new Error('group_not_found'));
    await expect(syncHangouts(db, GROUP, remote)).rejects.toThrow('group_not_found');
    expect([await db.hangouts.count(), await db.hangout_outbox.count()]).toEqual([0, 0]);
  });

  it('sends what waits for every group even when one fails, and waits without connection', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await add(list(1));
    await add(list(2), OTHER);
    const remote = makeRemote();
    remote.push.mockRejectedValueOnce(new Error('group_not_found'));
    await syncPendingHangouts(db, remote);
    expect(remote.push).toHaveBeenCalledTimes(2);
    expect(await db.hangout_outbox.count()).toBe(0);
    expect(error).toHaveBeenCalledOnce();

    await add(list(3));
    remote.push.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(syncPendingHangouts(db, remote)).rejects.toThrow('Failed to fetch');
    expect(await db.hangout_outbox.count()).toBe(1);
  });
});

describe('what was made before signing in', () => {
  const fill = async () => {
    await db.tools.put({ key: 'marcador', value: 1 });
    await storePack(db, pack(1));
    await db.hangouts.put({ scope: DEVICE_SCOPE, value: EMPTY_HANGOUTS });
  };
  const counts = () => Promise.all([db.tools.count(), db.party_packs.count(), db.hangouts.count()]);

  it('stays with the first account and never passes to the next one', async () => {
    await fill();
    await ensureOwner(db, ME);
    expect(await counts()).toEqual([1, 1, 1]);
    await ensureOwner(db, OTHER);
    expect(await counts()).toEqual([0, 0, 0]);
  });
});
