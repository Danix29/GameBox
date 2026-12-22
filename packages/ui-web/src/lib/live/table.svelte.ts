import type { Board, Logic } from '../board.svelte.ts';
import { errorCode, isNetworkError, toUserMessage } from '../errors.ts';
import { dropTool, readTool, writeTool } from '../tool-store.ts';
import { z } from 'zod';
import { getLiveTable, removeMember, type LiveView } from './api.ts';
import { joinTable, type TableChannel, type TableEvent } from './channel.ts';
import { Replica } from './replica.ts';

type Listener = (event: TableEvent, payload: unknown) => void;

/** A room open on this phone: who is in it, what the server says and how to talk to the rest. */
export class LiveTable {
  view = $state.raw<LiveView | null>(null);
  present = $state.raw<readonly string[]>([]);
  isConnected = $state(false);
  error = $state('');
  /** It was closed, or I am no longer in it. */
  isGone = $state(false);
  readonly id: string;
  #channel: TableChannel | null = null;
  #epoch = -1;
  #isOpen = false;
  #isStale = false;
  #running: Promise<void> | null = null;
  #listeners: readonly Listener[] = [];

  constructor(id: string) {
    this.id = id;
  }

  /** Returns how to leave nothing behind. */
  open(): () => void {
    this.#isOpen = true;
    const onreturn = () => {
      if (document.visibilityState === 'visible') void this.refresh();
    };
    window.addEventListener('online', onreturn);
    document.addEventListener('visibilitychange', onreturn);
    void this.refresh();
    return () => {
      this.#isOpen = false;
      window.removeEventListener('online', onreturn);
      document.removeEventListener('visibilitychange', onreturn);
      this.#hangUp();
      this.#listeners = [];
    };
  }

  /** News that arrive while reading start one more round, so the last one is never missed. */
  refresh(): Promise<void> {
    this.#isStale = true;
    this.#running ??= this.#read().finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  send(event: TableEvent, payload: Record<string, unknown>): void {
    this.#channel?.send(event, payload);
  }

  listen(listener: Listener): () => void {
    this.#listeners = [...this.#listeners, listener];
    return () => {
      this.#listeners = this.#listeners.filter((other) => other !== listener);
    };
  }

  nameOf(memberId: string): string {
    return this.view?.members.find(({ id }) => id === memberId)?.name ?? 'Alguien que ya no está';
  }

  /** Whoever created the room closes it for everyone. */
  async leave(): Promise<void> {
    if (this.view) await removeMember(this.view.my_member_id);
    this.isGone = true;
    this.#hangUp();
    void dropTool(boardKey(this.id));
  }

  async #read(): Promise<void> {
    while (this.#isStale && this.#isOpen && !this.isGone) {
      this.#isStale = false;
      try {
        const view = await getLiveTable(this.id);
        if (!this.#isOpen) return;
        this.view = view;
        this.error = '';
        this.#connect(view);
      } catch (error) {
        if (!this.#isOpen) return;
        if (errorCode(error) === 'room_not_found') {
          this.isGone = true;
          this.#hangUp();
          void dropTool(boardKey(this.id));
        } else if (!isNetworkError(error) || !this.view) {
          console.error(error);
          this.error = toUserMessage(error);
        }
      }
    }
  }

  #connect({ room, my_member_id }: LiveView): void {
    if (room.channel_epoch === this.#epoch) return;
    this.#hangUp();
    this.#epoch = room.channel_epoch;
    this.#channel = joinTable(room, my_member_id, {
      onmessage: (event, payload) => {
        if (event === 'room') void this.refresh();
        for (const listener of this.#listeners) listener(event, payload);
      },
      onpresence: (ids) => {
        this.present = ids;
      },
      onconnection: (isConnected) => {
        this.isConnected = isConnected;
        if (isConnected) void this.refresh();
      },
    });
  }

  #hangUp(): void {
    this.#channel?.close();
    this.#channel = null;
    this.#epoch = -1;
    this.isConnected = false;
    this.present = [];
  }
}

const boardKey = (roomId: string) => `live:${roomId}`;

/** The table of a room. Null until someone puts something on it. */
export class LiveBoard<S, A> implements Omit<Board<S, A>, 'state'> {
  state: S | null = $state.raw(null);
  /** False while the others may still tell what there is. */
  isReady = $state(false);
  readonly table: LiveTable;
  readonly round: number;
  readonly #logic: Logic<S, A>;
  #replica: Replica<S, A> | null = null;

  constructor(table: LiveTable, logic: Logic<S, A>, round: number) {
    this.table = table;
    this.round = round;
    this.#logic = logic;
  }

  /** Needs the room to be read already. Returns how to stop. */
  open(): () => void {
    let isOpen = true;
    const { table, round } = this;
    const stop = table.listen((event, payload) => this.#replica?.receive(event, payload));
    const savedSchema = z.object({ round: z.literal(round), version: z.number(), state: this.#logic.state });
    void readTool(boardKey(table.id), savedSchema).then((saved) => {
      const me = table.view?.my_member_id;
      if (!isOpen || !me) return;
      this.#replica = new Replica(
        this.#logic,
        {
          me,
          round,
          send: (event, payload) => table.send(event, payload),
          onchange: (state, version) => {
            this.state = state;
            this.isReady = this.#replica?.isReady ?? false;
            if (state !== null) void writeTool(boardKey(table.id), { round, version, state });
          },
        },
        saved,
      );
      this.state = this.#replica.state;
      this.meet();
      if (table.isConnected) this.#replica.greet();
    });
    return () => {
      isOpen = false;
      stop();
      this.#replica?.close();
      this.#replica = null;
    };
  }

  /** People came or went. */
  meet(): void {
    const { view, present } = this.table;
    this.#replica?.setPeople(view?.members.map(({ id }) => id) ?? [], present);
  }

  greet(): void {
    this.#replica?.greet();
  }

  play(action: A): void {
    this.#replica?.play(action);
  }

  replace(state: S): void {
    this.#replica?.replace(state);
  }
}
