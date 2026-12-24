import type { PlaySession } from '@gamebox/core';
import { liveQuery } from 'dexie';
import { db } from './db.ts';
import { readSessions } from './plays-db.ts';
import { shareView } from './shared-view.ts';

/** Live view of the matches on this device, those still to be sent included. */
class Plays {
  /** Newest first. Null until they have been read. */
  sessions = $state.raw<PlaySession[] | null>(null);
  /** Moment of the last match of each game. They come newest first, so the first one counts. */
  readonly lastPlayed = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built once and never changed
    const moments = new Map<string, number>();
    for (const { game_id: id, played_at: at } of this.sessions ?? []) {
      if (!moments.has(id)) moments.set(id, Date.parse(at));
    }
    return moments;
  });

  /** Call from an effect: returns the function that stops listening. */
  readonly connect = shareView(() => {
    const subscription = liveQuery(() => readSessions(db)).subscribe(
      (sessions) => {
        this.sessions = sessions;
      },
      (error: unknown) => console.error(error),
    );
    return () => subscription.unsubscribe();
  });
}

export const plays = new Plays();
