import { db } from './db.ts';
import { isNetworkError, toUserMessage } from './errors.ts';
import { libraryRemote } from './library-api.ts';
import { ensureOwner, syncLibrary } from './library-db.ts';
import { playsRemote } from './plays-api.ts';
import { unsentPacks } from './table-writes.ts';
import { syncPlays, type PlaysReport } from './plays-db.ts';

/** Coming back to the app reads the server again, but not every time someone looks at a message. */
const WAKE_MS = 60_000;
/** The live channel opens right after the first round, which already brought everything. */
const CONNECT_MS = 5_000;

/** An edit of the shelf does not need the matches: those are read with everything else. */
type Scope = 'library' | 'all';

/** Keeps this device and the server in step. Runs on opening, on reconnecting and after edits. */
class LibrarySync {
  status = $state<'idle' | 'syncing' | 'offline' | 'error'>('idle');
  error = $state('');
  /** When this device and the account last agreed, since the app was opened. */
  lastSync = $state.raw<Date | null>(null);
  /** Edits the server refused in this session. They were undone here. */
  rejected = $state(0);
  /** Why the last match was refused, in words. */
  playProblem = $state('');
  /** Achievements won with matches sent from here, waiting to be celebrated. */
  unlocked = $state.raw<readonly string[]>([]);
  #owner = '';
  #running: Promise<void> | null = null;
  #wanted: Scope | null = null;
  /** Start of the last whole round that has not failed. */
  #wholeAt = 0;
  #isListening = false;

  /** Resolves when the local data belongs to this account, before any network traffic. */
  async start(profileId: string): Promise<void> {
    await ensureOwner(db, profileId);
    if (this.#owner === profileId) return;
    this.#owner = profileId;
    if (!this.#isListening) {
      this.#isListening = true;
      addEventListener('online', () => void this.request());
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void this.#requestIfOlder(WAKE_MS);
      });
    }
    void this.request();
  }

  stop(): void {
    this.#owner = '';
    this.status = 'idle';
    this.error = '';
    this.unlocked = [];
    this.lastSync = null;
    this.#wholeAt = 0;
    this.forgetRejected();
  }

  forgetRejected(): void {
    this.rejected = 0;
    this.playProblem = '';
  }

  /** Requests made during a round start one more, so the last edit always goes out. */
  request(scope: Scope = 'all'): Promise<void> {
    if (!this.#owner) return Promise.resolve();
    if (this.#wanted !== 'all') this.#wanted = scope;
    this.#running ??= this.#loop().finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  /** The live channel is open, and something may have happened while it was not. */
  onconnected(): Promise<void> {
    return this.#requestIfOlder(CONNECT_MS);
  }

  #requestIfOlder(ageMs: number): Promise<void> {
    return Date.now() - this.#wholeAt < ageMs ? Promise.resolve() : this.request();
  }

  async #loop(): Promise<void> {
    while (this.#wanted && this.#owner) {
      const scope = this.#wanted;
      this.#wanted = null;
      await this.#round(this.#owner, scope);
    }
  }

  async #round(owner: string, scope: Scope): Promise<void> {
    if (!navigator.onLine) {
      this.status = 'offline';
      this.#wholeAt = 0;
      return;
    }
    this.status = 'syncing';
    const isWhole = scope === 'all' || Date.now() - this.#wholeAt >= WAKE_MS;
    if (isWhole) this.#wholeAt = Date.now();
    try {
      // The lock keeps two tabs from sending the same queue at once.
      const report = await navigator.locks.request('gamebox-sync', async () => {
        if (this.#owner !== owner) return null;
        const { rejected, plays } = await this.#exchange(owner, isWhole);
        // Written down without connection in screens that may not be open now.
        const [packs, changes] = await Promise.all([unsentPacks(db), db.hangout_outbox.count()]);
        if (packs.length > 0) await (await import('./pack-sync.ts')).syncPacks(db);
        if (changes > 0) {
          await (await import('./hangout-sync.ts')).syncPendingHangouts(db);
        }
        return { rejected: [...rejected, ...plays.rejected], unlocked: plays.unlocked };
      });
      if (!report || this.#owner !== owner) return;
      this.rejected += report.rejected.length;
      const refused = report.rejected.findLast(({ type }) => type === 'play');
      if (refused) this.playProblem = toUserMessage({ message: refused.reason });
      if (report.unlocked.length > 0) this.unlocked = [...this.unlocked, ...report.unlocked];
      this.error = '';
      this.status = 'idle';
      this.lastSync = new Date();
    } catch (error) {
      if (this.#owner !== owner) return;
      this.#wholeAt = 0;
      const isOffline = isNetworkError(error);
      if (!isOffline) console.error(error);
      this.error = isOffline ? '' : toUserMessage(error);
      this.status = isOffline ? 'offline' : 'error';
    }
  }

  async #exchange(owner: string, isWhole: boolean) {
    const nothing: PlaysReport = { rejected: [], unlocked: [] };
    const queued = await db.sync_outbox.count();
    const matches = queued === 0 ? 0 : await db.sync_outbox.where('type').equals('play').count();
    const readPlays = () => (isWhole || matches > 0 ? syncPlays(db, playsRemote, owner) : Promise.resolve(nothing));
    if (queued === 0) {
      const [{ rejected }, plays] = await Promise.all([syncLibrary(db, libraryRemote, owner), readPlays()]);
      return { rejected, plays };
    }
    // One after the other: a match may use a game created a moment ago.
    const { rejected } = await syncLibrary(db, libraryRemote, owner);
    return { rejected, plays: await readPlays() };
  }
}

export const librarySync = new LibrarySync();

export async function countPendingChanges(): Promise<number> {
  const counts = await Promise.all([
    db.sync_outbox.count(),
    unsentPacks(db).then(({ length }) => length),
    db.hangout_outbox.count(),
  ]);
  return counts.reduce((total, count) => total + count, 0);
}
