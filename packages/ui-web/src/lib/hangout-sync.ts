import { compactChanges, type HangoutChange } from '@gamebox/core/hangouts/changes';
import { hangoutResultsSchema, hangoutsSchema, type Hangouts } from '@gamebox/core/hangouts/plans';
import type * as z from 'zod/mini';
import type { GameBoxDatabase } from './db.ts';
import { errorCode, isNetworkError } from './errors.ts';
import { rpc } from './supabase.ts';

/** Limit of push_hangout_changes(). */
const BATCH = 200;

export interface HangoutRemote {
  get: (groupId: string) => Promise<Hangouts>;
  push: (groupId: string, changes: readonly HangoutChange[]) => Promise<z.infer<typeof hangoutResultsSchema>>;
}
const REMOTE: HangoutRemote = {
  get: async (groupId) => hangoutsSchema.parse(await rpc('get_hangouts', { target_group_id: groupId })),
  push: async (groupId, changes) =>
    hangoutResultsSchema.parse(await rpc('push_hangout_changes', { target_group_id: groupId, changes })),
};

/** Sends what is waiting and brings what there is. Returns the reason of the last refusal, or ''. */
export async function syncHangouts(
  database: GameBoxDatabase,
  scope: string,
  remote: HangoutRemote = REMOTE,
): Promise<string> {
  let refusal = '';
  const sentTournaments = new Set<string>();
  const { hangouts, hangout_outbox: outbox } = database;
  try {
    for (;;) {
      // Within a scope the index keeps the order in which they were written.
      const queued = await outbox.where('scope').equals(scope).limit(BATCH).toArray();
      if (queued.length === 0) break;
      const changes = compactChanges(queued.map(({ change }) => change));
      const results = await remote.push(scope, changes);
      changes.forEach((change, index) => {
        const result = results[index];
        if (result?.status === 'rejected') refusal = result.reason ?? 'invalid_hangout';
        else if (change.type === 'tournament') sentTournaments.add(change.data.id);
      });
      await database.transaction('rw', outbox, async () => {
        await outbox.bulkDelete(queued.map(({ id }) => id));
      });
      if (sentTournaments.size > 0) break;
    }
    const value = await remote.get(scope);
    await database.transaction('rw', hangouts, outbox, async () => {
      // Writing the same would draw the whole screen again.
      if (JSON.stringify((await hangouts.get(scope))?.value) !== JSON.stringify(value)) await hangouts.put({ scope, value });
      // Results written while the previous ones travelled go on top of those, not of an old version.
      for (const entry of await outbox.where('scope').equals(scope).toArray()) {
        const { change } = entry;
        if (change.type !== 'tournament' || !sentTournaments.has(change.data.id)) continue;
        const base = value.tournaments.find(({ id }) => id === change.data.id)?.updated_at ?? null;
        await outbox.put({ ...entry, change: { ...change, base } });
      }
    });
  } catch (error) {
    // No longer in the group: neither its data nor what was written for it have a place here.
    if (errorCode(error) === 'group_not_found') {
      await database.transaction('rw', hangouts, outbox, async () => {
        await hangouts.delete(scope);
        await outbox.where('scope').equals(scope).delete();
      });
    }
    throw error;
  }
  // More than one batch, or something new meanwhile.
  if (sentTournaments.size > 0 && (await outbox.where('scope').equals(scope).count()) > 0) {
    return (await syncHangouts(database, scope, remote)) || refusal;
  }
  return refusal;
}

/** Every group with something waiting, whichever screen is open. */
export async function syncPendingHangouts(database: GameBoxDatabase, remote: HangoutRemote = REMOTE): Promise<void> {
  const scopes = await database.hangout_outbox.orderBy('scope').uniqueKeys();
  for (const scope of scopes.map(String)) {
    try {
      const refusal = await syncHangouts(database, scope, remote);
      if (refusal) console.warn('The server refused a change of a hangout', refusal);
    } catch (error) {
      if (isNetworkError(error)) throw error;
      console.error(error);
    }
  }
}
