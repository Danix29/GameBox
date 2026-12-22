import { liveQuery } from 'dexie';
import { db, type PackRow } from '../../lib/db.ts';
import { isNetworkError, toUserMessage } from '../../lib/errors.ts';
import { syncPacks } from '../../lib/pack-sync.ts';

class PackStore {
  /** Null until they have been read. */
  rows = $state.raw<readonly PackRow[] | null>(null);
  error = $state('');

  connect(): () => void {
    const subscription = liveQuery(() => db.party_packs.toArray()).subscribe(
      (rows) => (this.rows = rows.filter(({ state }) => state !== 'to_delete')),
      (error: unknown) => {
        console.error(error);
        this.rows = [];
      },
    );
    return () => subscription.unsubscribe();
  }

  async refresh(): Promise<void> {
    try {
      const refusal = await syncPacks(db);
      this.error = refusal === null ? '' : toUserMessage(refusal);
    } catch (error) {
      if (isNetworkError(error)) return;
      console.error(error);
      this.error = toUserMessage(error);
    }
  }
}

export const packs = new PackStore();
