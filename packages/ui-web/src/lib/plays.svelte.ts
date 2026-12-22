import type { PlaySession } from '@gamebox/core';
import { liveQuery } from 'dexie';
import { db } from './db.ts';
import { readSessions } from './plays-db.ts';

/** Live view of the matches on this device, those still to be sent included. */
class Plays {
  /** Newest first. Null until they have been read. */
  sessions = $state.raw<PlaySession[] | null>(null);

  /** Call from an effect: returns the function that stops listening. */
  connect(): () => void {
    const subscription = liveQuery(() => readSessions(db)).subscribe(
      (sessions) => {
        this.sessions = sessions;
      },
      (error: unknown) => console.error(error),
    );
    return () => subscription.unsubscribe();
  }
}

export const plays = new Plays();
