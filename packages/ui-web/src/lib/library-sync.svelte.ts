import { db } from './db.ts';
import { isNetworkError, toUserMessage } from './errors.ts';
import { libraryRemote } from './library-api.ts';
import { ensureOwner, syncLibrary } from './library-db.ts';
import { playsRemote } from './plays-api.ts';
import { syncPlays } from './plays-db.ts';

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
  #isStale = false;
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
        if (document.visibilityState === 'visible') void this.request();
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
    this.forgetRejected();
  }

  forgetRejected(): void {
    this.rejected = 0;
    this.playProblem = '';
  }

  /** Requests made during a round start one more, so the last edit always goes out. */
  request(): Promise<void> {
    if (!this.#owner) return Promise.resolve();
    this.#isStale = true;
    this.#running ??= this.#loop().finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  async #loop(): Promise<void> {
    while (this.#isStale && this.#owner) {
      this.#isStale = false;
      await this.#round(this.#owner);
    }
  }

  async #round(owner: string): Promise<void> {
    if (!navigator.onLine) {
      this.status = 'offline';
      return;
    }
    this.status = 'syncing';
    try {
      // The lock keeps two tabs from sending the same queue at once.
      const report = await navigator.locks.request('gamebox-sync', async () => {
        if (this.#owner !== owner) return null;
        // In this order: a match may use a game created a moment ago.
        const { rejected } = await syncLibrary(db, libraryRemote, owner);
        const plays = await syncPlays(db, playsRemote, owner);
        // Written down without connection in screens that may not be open now.
        if ((await db.party_packs.where('state').notEqual('synced').count()) > 0) {
          await (await import('./pack-sync.ts')).syncPacks(db);
        }
        if ((await db.hangout_outbox.count()) > 0) {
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
      const isOffline = isNetworkError(error);
      if (!isOffline) console.error(error);
      this.error = isOffline ? '' : toUserMessage(error);
      this.status = isOffline ? 'offline' : 'error';
    }
  }
}

export const librarySync = new LibrarySync();
export async function countPendingChanges(): Promise<number> {
  const counts = await Promise.all([
    db.sync_outbox.count(),
    db.party_packs.where('state').notEqual('synced').count(),
    db.hangout_outbox.count(),
  ]);
  return counts.reduce((total, count) => total + count, 0);
}
