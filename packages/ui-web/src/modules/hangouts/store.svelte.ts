import { applyHangoutChange, EMPTY_HANGOUTS, type HangoutChange } from '@gamebox/core/hangouts/changes';
import type { PersonRef } from '@gamebox/core/hangouts/expenses';
import type { Hangouts } from '@gamebox/core/hangouts/plans';
import { liveQuery } from 'dexie';
import { SvelteDate } from 'svelte/reactivity';
import { db, DEVICE_SCOPE } from '../../lib/db.ts';
import { isNetworkError, toUserMessage } from '../../lib/errors.ts';
import { syncHangouts } from '../../lib/hangout-sync.ts';
import { supabase } from '../../lib/supabase.ts';

const nowText = (): string => new SvelteDate().toISOString();

/** The hangouts of a group, or those that only exist on this phone. Works without connection. */
export class HangoutStore {
  /** Null until they have been read. */
  value = $state.raw<Hangouts | null>(null);
  pending = $state(0);
  error = $state('');
  readonly scope: string;
  readonly me: PersonRef;
  #running: Promise<void> | null = null;
  #isStale = false;
  #isOpen = false;

  constructor(scope: string, me: PersonRef) {
    this.scope = scope;
    this.me = me;
  }

  get isShared(): boolean {
    return this.scope !== DEVICE_SCOPE;
  }

  /** Returns how to leave nothing behind. */
  open(): () => void {
    this.#isOpen = true;
    const { scope, me } = this;
    const subscription = liveQuery(async () => {
      const [row, queued] = await Promise.all([
        db.hangouts.get(scope),
        db.hangout_outbox.where('scope').equals(scope).sortBy('id'),
      ]);
      const shown = queued.reduce(
        (state, { change, at }) => applyHangoutChange(state, change, { me, now: at }),
        row?.value ?? EMPTY_HANGOUTS,
      );
      return { shown, pending: queued.length };
    }).subscribe(
      ({ shown, pending }) => {
        [this.value, this.pending] = [shown, pending];
      },
      (error: unknown) => {
        console.error(error);
        this.value = EMPTY_HANGOUTS;
        this.error = toUserMessage(error);
      },
    );
    const stopListening = this.isShared ? this.#listen() : undefined;
    return () => {
      this.#isOpen = false;
      subscription.unsubscribe();
      stopListening?.();
    };
  }

  /** `as` is whoever has the phone in their hand, when it goes round. */
  async change(change: HangoutChange, as: PersonRef = this.me): Promise<void> {
    const at = nowText();
    if (this.isShared) {
      await db.hangout_outbox.add({ scope: this.scope, change, at });
      void this.refresh();
      return;
    }
    await db.transaction('rw', db.hangouts, async () => {
      const value = (await db.hangouts.get(this.scope))?.value ?? EMPTY_HANGOUTS;
      await db.hangouts.put({ scope: this.scope, value: applyHangoutChange(value, change, { me: as, now: at }) });
    });
  }

  /** Requests made during a round start one more, so the last change always goes out. */
  refresh(): Promise<void> {
    if (!this.isShared) return Promise.resolve();
    this.#isStale = true;
    this.#running ??= this.#loop().finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  async #loop(): Promise<void> {
    while (this.#isStale && this.#isOpen) {
      this.#isStale = false;
      try {
        // The same lock as the rest of the queue: nothing is sent twice.
        const refusal = await navigator.locks.request('gamebox-sync', () => syncHangouts(db, this.scope));
        this.error = refusal && toUserMessage({ message: refusal });
      } catch (error) {
        if (isNetworkError(error)) return;
        console.error(error);
        this.error = toUserMessage(error);
      }
    }
  }

  /** The server only says that something changed: what it is, each one asks with their own session. */
  #listen(): () => void {
    const client = supabase();
    const channel = client.channel(`hangouts:${this.scope}`, { config: { private: true } });
    const refresh = () => void this.refresh();
    let isOpen = true;
    channel.on('broadcast', { event: 'hangouts' }, refresh);
    void client.realtime
      .setAuth()
      .catch((error: unknown) => console.warn('Realtime without a fresh token', error))
      .then(() => {
        if (!isOpen) return;
        // What happened before connecting was missed.
        channel.subscribe((status) => {
          if (isOpen && status === 'SUBSCRIBED') refresh();
        });
      });
    addEventListener('online', refresh);
    refresh();
    return () => {
      isOpen = false;
      removeEventListener('online', refresh);
      void client.removeChannel(channel);
    };
  }
}
