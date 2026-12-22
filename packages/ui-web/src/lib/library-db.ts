import {
  gameSchema,
  MANUAL_COVER_TARGET_BYTES,
  normalizeTitle,
  PUSH_BATCH_MAX,
  type CustomGameInput,
  type Game,
  type LibraryDelta,
  type LibraryItem,
  type PushResult,
} from '@gamebox/core';
import { listGuestTables, type GameBoxDatabase, type OutboxEntry } from './db.ts';
import { isNetworkError } from './errors.ts';

/** The server side of the sync. Tests replace it with a fake. */
export interface LibraryRemote {
  push(games: CustomGameInput[], items: LibraryItem[]): Promise<PushResult>;
  pull(since: string | null): Promise<LibraryDelta>;
  uploadCover(path: string, blob: Blob): Promise<void>;
  deleteCover(path: string): Promise<void>;
}

export interface SyncReport {
  /** Changes the server refused for good. They were undone on this device. */
  rejected: { type: 'game' | 'item' | 'cover' | 'play'; reason: string }[];
}

const itemKey = (id: string) => `item:${id}`;
const gameKey = (id: string) => `game:${id}`;

/** Prepares the device for an account and forgets whatever another one left behind. */
export async function ensureOwner(db: GameBoxDatabase, profileId: string): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    if (await isOwner(db, profileId)) return;
    // The profile was read a moment ago for this same account.
    const profile = await db.snapshots.get('profile');
    // Without a previous owner, what is here was made before signing in, and it stays.
    const kept = (await db.meta.get('owner')) ? [] : listGuestTables(db).map(({ name }) => name);
    await Promise.all(db.tables.filter(({ name }) => !kept.includes(name)).map((table) => table.clear()));
    if (profile) await db.snapshots.put(profile);
    await db.meta.put({ key: 'owner', value: profileId });
  });
}

export const isOwner = async (db: GameBoxDatabase, profileId: string) =>
  (await db.meta.get('owner'))?.value === profileId;

// Local writes ---------------------------------------------------------------

/**
 * Time of an edit for last-write-wins. Always later than the version being edited, so a
 * device with a slow clock can still change what it sees.
 */
export function editTime(previous: string | null, now = Date.now()): string {
  const last = previous === null ? 0 : Date.parse(previous);
  return new Date(Math.max(now, last + 1)).toISOString();
}

/** Saves on the device and queues the upload in one step: either both happen or neither. */
export async function saveItems(db: GameBoxDatabase, items: readonly LibraryItem[]): Promise<void> {
  const stamped = items.map((item) => ({
    ...item,
    client_updated_at: editTime(item.client_updated_at),
  }));
  await db.transaction('rw', db.user_library_items, db.sync_outbox, async () => {
    await db.user_library_items.bulkPut(stamped);
    await db.sync_outbox.bulkPut(
      stamped.map((payload) => ({
        key: itemKey(payload.id),
        type: 'item' as const,
        payload,
        version: crypto.randomUUID(),
      })),
    );
  });
}

export const deleteItem = (db: GameBoxDatabase, item: LibraryItem): Promise<void> =>
  saveItems(db, [{ ...item, deleted_at: new Date().toISOString() }]);

const toLocalGame = (input: CustomGameInput, createdAt: string | undefined): Game => {
  const now = new Date().toISOString();
  // Parsing drops the description and the matrix, which live in their own tables.
  return gameSchema.parse({
    ...input,
    normalized_title: normalizeTitle(input.title),
    external_ids: {},
    is_custom: true,
    is_mine: true,
    created_at: createdAt ?? now,
    updated_at: now,
  });
};
const toGameEntry = (payload: CustomGameInput): OutboxEntry => ({
  key: gameKey(payload.id),
  type: 'game',
  payload,
  version: crypto.randomUUID(),
});

/** Many new games at once, for imports: they have no cover, description or matrix yet. */
export async function saveNewCustomGames(
  db: GameBoxDatabase,
  inputs: readonly CustomGameInput[],
): Promise<void> {
  await db.transaction('rw', db.games, db.sync_outbox, async () => {
    await db.games.bulkAdd(inputs.map((input) => toLocalGame(input, undefined)));
    await db.sync_outbox.bulkPut(inputs.map(toGameEntry));
  });
}

export async function saveCustomGame(
  db: GameBoxDatabase,
  input: CustomGameInput,
  newCover?: Blob,
): Promise<void> {
  if (newCover && newCover.size > MANUAL_COVER_TARGET_BYTES) throw new RangeError('cover_too_large');
  const { description, crossplay } = input;
  const now = new Date().toISOString();
  await db.transaction(
    'rw',
    [db.games, db.game_crossplay_matrix, db.game_translations, db.sync_outbox, db.covers],
    async () => {
      const previous = await db.games.get(input.id);
      if (newCover && input.cover_url) {
        await db.covers.put({ path: input.cover_url, blob: newCover, state: 'to_upload' });
      }
      const oldCover = previous?.cover_url;
      if (oldCover?.startsWith('manual-covers/') && oldCover !== input.cover_url) {
        await db.covers.put({ path: oldCover, blob: new Blob(), state: 'to_delete' });
      }
      await db.games.put(toLocalGame(input, previous?.created_at));
      await db.game_crossplay_matrix.where('game_id').equals(input.id).delete();
      await db.game_crossplay_matrix.bulkPut(crossplay.map((row) => ({ ...row, game_id: input.id })));
      await db.game_translations.where('game_id').equals(input.id).delete();
      if (description) {
        await db.game_translations.put({
          game_id: input.id,
          lang: 'es',
          description,
          quick_rules_md: null,
          source_hash: null,
          translated_at: now,
        });
      }
      await db.sync_outbox.put(toGameEntry(input));
    },
  );
}

// Sync -----------------------------------------------------------------------

async function uploadCovers(db: GameBoxDatabase, remote: LibraryRemote, report: SyncReport) {
  for (const cover of await db.covers.where('state').equals('to_upload').toArray()) {
    try {
      await remote.uploadCover(cover.path, cover.blob);
    } catch (error) {
      if (isNetworkError(error)) throw error;
      // The game keeps working with the local copy; retrying would fail the same way.
      report.rejected.push({ type: 'cover', reason: 'cover_rejected' });
    }
    await db.covers.update(cover.path, { state: 'stored' });
  }
}

async function deleteCovers(db: GameBoxDatabase, remote: LibraryRemote) {
  for (const { path } of await db.covers.where('state').equals('to_delete').toArray()) {
    await remote.deleteCover(path);
    await db.covers.delete(path);
  }
}

/** Sends the queue, games before the items that use them. Returns whether the server won any. */
async function pushOutbox(db: GameBoxDatabase, remote: LibraryRemote, report: SyncReport) {
  const queued = [
    ...(await db.sync_outbox.where('type').equals('game').toArray()),
    ...(await db.sync_outbox.where('type').equals('item').toArray()),
  ];
  let serverWon = false;
  for (let start = 0; start < queued.length; start += PUSH_BATCH_MAX) {
    const batch = queued.slice(start, start + PUSH_BATCH_MAX);
    const results = await remote.push(
      batch.flatMap((entry) => (entry.type === 'game' ? [entry.payload] : [])),
      batch.flatMap((entry) => (entry.type === 'item' ? [entry.payload] : [])),
    );
    const sent = new Map(batch.map((entry): [string, OutboxEntry] => [entry.key, entry]));
    await db.transaction('rw', db.sync_outbox, async () => {
      for (const { type, id, status, reason } of results) {
        const entry = sent.get(`${type}:${id}`);
        if (!entry) continue;
        if (status === 'rejected') report.rejected.push({ type, reason: reason ?? 'unknown' });
        if (status !== 'ok') serverWon = true;
        const current = await db.sync_outbox.get(entry.key);
        if (current?.version === entry.version) await db.sync_outbox.delete(entry.key);
      }
    });
  }
  return serverWon;
}

/**
 * Applies what changed on the server. Rows with a queued edit are left alone: that edit is
 * newer than what this device knows and the server will decide when it arrives.
 */
async function applyDelta(
  db: GameBoxDatabase,
  owner: string,
  delta: LibraryDelta,
  isFull: boolean,
) {
  const tables = [
    db.games,
    db.platforms,
    db.game_crossplay_matrix,
    db.game_translations,
    db.user_library_items,
    db.sync_outbox,
    db.meta,
  ];
  await db.transaction('rw', tables, async () => {
    // Signed out while the answer was on its way: do not leave anything behind.
    if (!(await isOwner(db, owner))) return;
    const queue = await db.sync_outbox.toArray();
    const queued = new Set(queue.map((entry) => entry.key));
    const canReplaceGame = (id: string) => !queued.has(gameKey(id));

    if (isFull) {
      const needed = new Set(
        queue.flatMap((entry) => (entry.type === 'item' ? [entry.payload.game_id] : [])),
      );
      const isObsolete = (id: string) => canReplaceGame(id) && !needed.has(id);
      await db.user_library_items.filter((item) => !queued.has(itemKey(item.id))).delete();
      await db.games.filter((game) => isObsolete(game.id)).delete();
      await db.game_crossplay_matrix.filter((row) => isObsolete(row.game_id)).delete();
      await db.game_translations.filter((row) => isObsolete(row.game_id)).delete();
    }

    const games = delta.games.filter((game) => canReplaceGame(game.id));
    const gameIds = games.map((game) => game.id);
    await db.game_crossplay_matrix.where('game_id').anyOf(gameIds).delete();
    await db.game_translations.where('game_id').anyOf(gameIds).delete();
    await db.games.bulkPut(games);
    await db.game_crossplay_matrix.bulkPut(
      delta.crossplay.filter((row) => canReplaceGame(row.game_id)),
    );
    await db.game_translations.bulkPut(
      delta.translations.filter((row) => canReplaceGame(row.game_id)),
    );
    await db.platforms.bulkPut(delta.platforms);

    const items = delta.items.filter((item) => !queued.has(itemKey(item.id)));
    await db.user_library_items.bulkPut(items.filter((item) => item.deleted_at === null));
    await db.user_library_items.bulkDelete(
      items.filter((item) => item.deleted_at !== null).map((item) => item.id),
    );
    // Shelves of groups this person has left or been removed from.
    const groups = new Set(delta.group_ids);
    await db.user_library_items
      .filter((item) => item.owner_group_id !== null && !groups.has(item.owner_group_id))
      .delete();
    await db.meta.put({ key: 'cursor', value: delta.cursor });
  });
}

/** One full round: send, receive, tidy up. Safe to repeat and to interrupt at any point. */
export async function syncLibrary(
  db: GameBoxDatabase,
  remote: LibraryRemote,
  owner: string,
): Promise<SyncReport> {
  const report: SyncReport = { rejected: [] };
  if (!(await isOwner(db, owner))) return report;
  await uploadCovers(db, remote, report);
  // A refused edit leaves a wrong local row that no delta would fix, so read everything again.
  if (await pushOutbox(db, remote, report)) await db.meta.delete('cursor');
  const since = (await db.meta.get('cursor'))?.value ?? null;
  await applyDelta(db, owner, await remote.pull(since), since === null);
  await deleteCovers(db, remote);
  return report;
}
