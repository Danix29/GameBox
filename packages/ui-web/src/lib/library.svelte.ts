import type { GameTranslation, LibraryItem, Platform } from '@gamebox/core';
import { liveQuery } from 'dexie';
import { db } from './db.ts';
import { indexCatalog, type Catalog } from './catalog-index.ts';
import { shareView } from './shared-view.ts';

/** Live view of the local database: any write, here or in another tab, updates the screen. */
class Library {
  items = $state.raw<LibraryItem[] | null>(null);
  catalog = $state.raw<Catalog>(indexCatalog({ games: [], crossplay: [] }));
  platforms = $state.raw<Platform[]>([]);
  readonly #platformNames = $derived(new Map(this.platforms.map(({ id, name }) => [id, name])));
  /** Games with a copy of mine or of my groups: those with a sheet to open. */
  readonly shelved = $derived(
    new Set((this.items ?? []).filter(({ deleted_at }) => deleted_at === null).map(({ game_id }) => game_id)),
  );
  pending = $state(0);
  failed = $state(false);

  /** Call from an effect: returns the function that stops listening. */
  readonly connect = shareView(() => {
    const onError = (error: unknown) => {
      console.error(error);
      this.failed = true;
    };
    // The first time, the copies wait for their games: one drawing instead of two.
    let hasCatalog = false;
    let early: LibraryItem[] | null = null;
    const subscriptions = [
      liveQuery(() => db.user_library_items.toArray()).subscribe((items) => {
        if (hasCatalog) this.items = items;
        else early = items;
      }, onError),
      liveQuery(async () => {
        const [games, crossplay] = await Promise.all([
          db.games.toArray(),
          db.game_crossplay_matrix.toArray(),
        ]);
        return indexCatalog({ games, crossplay });
      }).subscribe((catalog) => {
        this.catalog = catalog;
        hasCatalog = true;
        if (early) this.items = early;
        early = null;
      }, onError),
      liveQuery(() => db.platforms.toArray()).subscribe((platforms) => {
        this.platforms = platforms.sort((a, b) => a.sort_order - b.sort_order);
      }, onError),
      liveQuery(() => db.sync_outbox.count()).subscribe((count) => {
        this.pending = count;
      }, onError),
    ];
    return () => subscriptions.forEach((subscription) => subscription.unsubscribe());
  });

  platformName(id: string): string {
    return this.#platformNames.get(id) ?? id;
  }
}

export const library = new Library();

/** The long texts are read one game at a time: only an open sheet shows them. */
export function watchTranslations(gameId: string, onchange: (rows: GameTranslation[]) => void): () => void {
  const subscription = liveQuery(() => db.game_translations.where('game_id').equals(gameId).toArray()).subscribe(
    onchange,
    (error: unknown) => console.error(error),
  );
  return () => subscription.unsubscribe();
}
