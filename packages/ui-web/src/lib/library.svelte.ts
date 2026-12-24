import type { LibraryItem, Platform } from '@gamebox/core';
import { liveQuery } from 'dexie';
import { db } from './db.ts';
import { indexCatalog, type Catalog } from './catalog-index.ts';

/** Live view of the local database: any write, here or in another tab, updates the screen. */
class Library {
  items = $state.raw<LibraryItem[] | null>(null);
  catalog = $state.raw<Catalog>(indexCatalog({ games: [], crossplay: [], translations: [] }));
  platforms = $state.raw<Platform[]>([]);
  /** Games with a copy of mine or of my groups: those with a sheet to open. */
  readonly shelved = $derived(
    new Set((this.items ?? []).filter(({ deleted_at }) => deleted_at === null).map(({ game_id }) => game_id)),
  );
  pending = $state(0);
  failed = $state(false);

  /** Call from an effect: returns the function that stops listening. */
  connect(): () => void {
    const onError = (error: unknown) => {
      console.error(error);
      this.failed = true;
    };
    const subscriptions = [
      liveQuery(() => db.user_library_items.toArray()).subscribe((items) => {
        this.items = items;
      }, onError),
      liveQuery(async () => {
        const [games, crossplay, translations] = await Promise.all([
          db.games.toArray(),
          db.game_crossplay_matrix.toArray(),
          db.game_translations.toArray(),
        ]);
        return indexCatalog({ games, crossplay, translations });
      }).subscribe((catalog) => {
        this.catalog = catalog;
      }, onError),
      liveQuery(() => db.platforms.toArray()).subscribe((platforms) => {
        this.platforms = platforms.sort((a, b) => a.sort_order - b.sort_order);
      }, onError),
      liveQuery(() => db.sync_outbox.count()).subscribe((count) => {
        this.pending = count;
      }, onError),
    ];
    return () => subscriptions.forEach((subscription) => subscription.unsubscribe());
  }

  platformName(id: string): string {
    return this.platforms.find((platform) => platform.id === id)?.name ?? id;
  }
}

export const library = new Library();
