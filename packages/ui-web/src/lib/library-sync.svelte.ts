import { db } from './db.ts';
import { isNetworkError, toUserMessage } from './errors.ts';
import { libraryRemote } from './library-api.ts';
import { ensureOwner, syncLibrary } from './library-db.ts';

/** Keeps this device and the server in step. Runs on opening, on reconnecting and after edits. */
class LibrarySync {
  status = $state<'idle' | 'syncing' | 'offline' | 'error'>('idle');
  error = $state('');
  /** Edits the server refused in this session. They were undone here. */
  rejected = $state(0);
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
    this.rejected = 0;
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
      const report = await navigator.locks.request('gamebox-sync', async () =>
        this.#owner === owner ? syncLibrary(db, libraryRemote, owner) : null,
      );
      if (!report || this.#owner !== owner) return;
      this.rejected += report.rejected.length;
      this.error = '';
      this.status = 'idle';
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
export const countPendingChanges = (): Promise<number> => db.sync_outbox.count();
