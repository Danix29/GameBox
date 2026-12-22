import {
  historyChecksum,
  type Activity,
  type LoggedSession,
  type PlayHistory,
  type PlaySession,
  type PlaySessionInput,
} from '@gamebox/core';
import type { GameBoxDatabase, OutboxEntry, QueuedPlay, SessionPlayerRow } from './db.ts';
import { errorCode, isNetworkError } from './errors.ts';
import { isOwner, type SyncReport } from './library-db.ts';

/** The server side of the matches. Tests replace it with a fake. */
export interface PlaysRemote {
  log(input: PlaySessionInput): Promise<LoggedSession>;
  update(sessionId: string, input: PlaySessionInput): Promise<unknown>;
  history(since: string | null): Promise<PlayHistory>;
  activity(): Promise<Activity>;
}

export interface PlaysReport extends SyncReport {
  /** Achievements won by the matches just sent. */
  unlocked: string[];
}

/** Names and hidden games change without the match changing: read everything once a day. */
const FULL_READ_MS = 24 * 3_600_000;
/** Refusals that say nothing about the match itself, which stays in the queue. */
const TEMPORARY = ['not_authenticated', 'too_many_sessions'];

const playKey = (clientId: string) => `play:${clientId}`;

// Local ----------------------------------------------------------------------

/** Writes a match down, with or without connection. The same `client_id` replaces the last one. */
export async function queuePlay(
  db: GameBoxDatabase,
  play: Omit<QueuedPlay, 'isRevised'>,
  /** It may have been sent while it was being edited. */
  isEdit = false,
): Promise<void> {
  const key = playKey(play.payload.client_id);
  await db.transaction('rw', db.sync_outbox, async () => {
    const isRevised = isEdit || (await db.sync_outbox.get(key)) !== undefined;
    const entry: OutboxEntry = {
      ...play,
      key,
      type: 'play',
      isRevised,
      version: crypto.randomUUID(),
    };
    await db.sync_outbox.put(entry);
  });
}

export const discardPlay = (db: GameBoxDatabase, clientId: string): Promise<void> =>
  db.sync_outbox.delete(playKey(clientId));

/** A queued match, looking like those of the server. Its ratings come later. */
export function toLocalSession({ payload, game, names }: QueuedPlay, myId: string): PlaySession {
  const { participants, client_id, ...fields } = payload;
  return {
    ...fields,
    id: client_id,
    client_id,
    created_by_profile_id: myId,
    updated_at: payload.played_at,
    game,
    participants: participants.map(({ guest_name, ...player }, seat) => ({
      ...player,
      id: `${client_id}:${seat}`,
      name: guest_name ?? names[player.profile_id ?? ''] ?? 'Alguien',
      is_winner: fields.is_coop
        ? (fields.coop_won ?? false)
        : player.is_winner || player.rank === 1,
      elo_before: null,
      elo_after: null,
    })),
  };
}

/** Still to be sent: the server gives its own id later. */
export const isPendingPlay = ({ id, client_id }: Pick<PlaySession, 'id' | 'client_id'>): boolean =>
  id === client_id;

/** Every match on this device, those still to be sent included, newest first. */
export async function readSessions(db: GameBoxDatabase): Promise<PlaySession[]> {
  const [rows, players, queue, owner] = await Promise.all([
    db.play_sessions.toArray(),
    db.session_participants.toArray(),
    db.sync_outbox.where('type').equals('play').toArray(),
    db.meta.get('owner'),
  ]);
  const seats = new Map<string, PlaySession['participants']>(rows.map(({ id }) => [id, []]));
  for (const { session_id, ...player } of players) seats.get(session_id)?.push(player);
  const pending = queue.flatMap((entry) =>
    entry.type === 'play' ? [toLocalSession(entry, owner?.value ?? '')] : [],
  );
  // The version in the queue is newer than the one of the server.
  const replaced = new Set(pending.map(({ client_id }) => client_id));
  return [
    ...pending,
    ...rows
      .filter(({ client_id }) => client_id === null || !replaced.has(client_id))
      .map((row) => ({ ...row, participants: seats.get(row.id) ?? [] })),
  ].sort((a, b) => Date.parse(b.played_at) - Date.parse(a.played_at) || b.id.localeCompare(a.id));
}

const putSessions = async (db: GameBoxDatabase, sessions: readonly PlaySession[]) => {
  await db.session_participants
    .where('session_id')
    .anyOf(sessions.map(({ id }) => id))
    .delete();
  const players: SessionPlayerRow[] = [];
  const rows = sessions.map(({ participants, ...row }) => {
    players.push(...participants.map((player) => ({ ...player, session_id: row.id })));
    return row;
  });
  await db.play_sessions.bulkPut(rows);
  await db.session_participants.bulkPut(players);
};

// Sync -----------------------------------------------------------------------

/** Our database raises P0001, and Postgres refuses with 22xxx, 23xxx or 42501. */
const isRefusal = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  /^(P0001|22...|23...|42501)$/.test(String(error.code)) &&
  !TEMPORARY.includes(errorCode(error));

async function send(entry: QueuedPlay, remote: PlaysRemote): Promise<LoggedSession> {
  const logged = await remote.log(entry.payload);
  if (logged.created || !entry.isRevised) return logged;
  // An earlier version had arrived although its answer was lost: bring it up to date.
  try {
    await remote.update(logged.session_id, entry.payload);
  } catch (error) {
    // Deleted from another device in the meantime: nothing to bring up to date.
    if (errorCode(error) !== 'session_not_found') throw error;
  }
  return logged;
}

/** One by one: each is safe to repeat, so the queue can stop at any point. */
async function pushPlays(db: GameBoxDatabase, remote: PlaysRemote, owner: string): Promise<PlaysReport> {
  const report: PlaysReport = { rejected: [], unlocked: [] };
  const queue = await db.sync_outbox.where('type').equals('play').toArray();
  for (const entry of queue) {
    if (entry.type !== 'play') continue;
    let sent: LoggedSession | null = null;
    try {
      sent = await send(entry, remote);
      report.unlocked.push(...sent.unlocked);
    } catch (error) {
      if (isNetworkError(error) || !isRefusal(error)) throw error;
      report.rejected.push({ type: 'play', reason: errorCode(error) });
    }
    const tables = [db.sync_outbox, db.play_sessions, db.session_participants, db.meta];
    await db.transaction('rw', tables, async () => {
      const current = await db.sync_outbox.get(entry.key);
      // Edited while it was on its way: the new version goes out in the next round.
      if (current?.version !== entry.version) return;
      await db.sync_outbox.delete(entry.key);
      if (!sent || !(await isOwner(db, owner))) return;
      // It stays on the screen until the history brings it with its ratings.
      const { session_id: id } = sent;
      const local = toLocalSession(entry, owner);
      const participants = local.participants.map((player, seat) => ({ ...player, id: `${id}:${seat}` }));
      await putSessions(db, [{ ...local, id, participants }]);
    });
  }
  return report;
}

async function applyHistory(
  db: GameBoxDatabase,
  owner: string,
  { sessions, cursor }: PlayHistory,
  isFull: boolean,
): Promise<void> {
  await db.transaction('rw', db.play_sessions, db.session_participants, db.meta, async () => {
    if (!(await isOwner(db, owner))) return;
    if (isFull) {
      await db.play_sessions.clear();
      await db.session_participants.clear();
      await db.meta.put({ key: 'play_full_at', value: String(Date.now()) });
    }
    await putSessions(db, sessions);
    await db.meta.put({ key: 'play_cursor', value: cursor });
  });
}

const matchesServer = async (db: GameBoxDatabase, { total, checksum }: PlayHistory) => {
  const ids = await db.play_sessions.toCollection().primaryKeys();
  return ids.length === total && historyChecksum(ids) === checksum;
};

/** Small lists that the server always gives whole. */
async function applyActivity(db: GameBoxDatabase, owner: string, activity: Activity): Promise<void> {
  const tables = [
    db.player_ratings,
    db.achievements,
    db.user_achievements,
    db.borrow_requests,
    db.notification_inbox,
    db.meta,
  ];
  await db.transaction('rw', tables, async () => {
    if (!(await isOwner(db, owner))) return;
    await Promise.all([
      db.player_ratings.clear(),
      db.achievements.clear(),
      db.user_achievements.clear(),
      db.borrow_requests.clear(),
      db.notification_inbox.clear(),
    ]);
    await db.player_ratings.bulkPut(activity.ratings);
    await db.achievements.bulkPut(activity.achievements);
    await db.user_achievements.bulkPut(activity.unlocked);
    await db.borrow_requests.bulkPut(activity.borrow_requests);
    await db.notification_inbox.bulkPut(activity.notifications);
    await db.meta.put({ key: 'metrics', value: JSON.stringify(activity.metrics) });
  });
}

/** One full round: send the matches written here and read the rest. Safe to repeat. */
export async function syncPlays(
  db: GameBoxDatabase,
  remote: PlaysRemote,
  owner: string,
): Promise<PlaysReport> {
  if (!(await isOwner(db, owner))) return { rejected: [], unlocked: [] };
  const report = await pushPlays(db, remote, owner);
  const cursor = (await db.meta.get('play_cursor'))?.value ?? null;
  const fullAt = Number((await db.meta.get('play_full_at'))?.value ?? 0);
  const since = Date.now() - fullAt < FULL_READ_MS ? cursor : null;
  const history = await remote.history(since);
  await applyHistory(db, owner, history, since === null);
  if (since !== null && !(await matchesServer(db, history))) {
    // Deleted, blocked or out of a group: something I could see is gone.
    await applyHistory(db, owner, await remote.history(null), true);
  }
  await applyActivity(db, owner, await remote.activity());
  return report;
}
