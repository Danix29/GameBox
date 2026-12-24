import * as z from 'zod/mini';
import type { Logic } from '../board.svelte.ts';

/** How long whoever arrives waits for news before deciding that there are none. */
export const GREETING_MS = 1200;
const RESEND_MS = 2000;
/** Between two people who could answer the same question. */
const TURN_MS = 150;
const ACKS_MAX = 40;

const idSchema = z.string().check(z.minLength(1), z.maxLength(40));
const countSchema = z.int().check(z.gte(0));
const stateMessageSchema = z.object({
  /** Round of the room. */
  r: countSchema,
  /** Version: every change adds one. */
  v: countSchema,
  by: idSchema,
  /** Clock of whoever sends it. */
  at: z.number(),
  /** Actions already included. */
  acks: z.array(idSchema).check(z.maxLength(ACKS_MAX)),
  s: z.unknown(),
});
const actionMessageSchema = z.object({ r: countSchema, id: idSchema, by: idSchema, a: z.unknown() });
const helloMessageSchema = z.object({ r: countSchema, v: countSchema, by: idSchema });

export interface ReplicaLink<S> {
  me: string;
  round: number;
  send: (event: 'state' | 'action' | 'hello', payload: Record<string, unknown>) => void;
  onchange: (state: S | null, version: number) => void;
}

/**
 * The same state on several phones, without a server that knows the rules. Of the people who are
 * present, the one who sat down first decides: the rest send what they want to do and see it at
 * once, while the answer arrives. Nothing received is used without validating it.
 */
export class Replica<S, A> {
  /** True when there is nothing else to wait for. */
  isReady = false;
  #state: S | null = null;
  #version = 0;
  #writer = '';
  #acks: string[] = [];
  #pending: { id: string; action: A }[] = [];
  /** `state` worked out, until something changes. Screens ask for it many times. */
  #shown: S | null = null;
  #present: readonly string[] = [];
  #seats: readonly string[] = [];
  /** A resend is on its way. */
  #isWaiting = false;
  /** Someone else answered the last greeting. */
  #isAnswered = false;
  #timers = new Set<ReturnType<typeof setTimeout>>();
  readonly #logic: Logic<S, A>;
  readonly #link: ReplicaLink<S>;

  constructor(logic: Logic<S, A>, link: ReplicaLink<S>, saved?: { state: S; version: number }) {
    this.#logic = logic;
    this.#link = link;
    if (saved) {
      this.#state = this.#shown = saved.state;
      this.#version = saved.version;
    }
  }

  /** What the others confirmed, plus what I have just done. */
  get state(): S | null {
    return this.#shown;
  }

  #applyMine(state: S): S {
    return this.#pending.reduce((next, { action }) => this.#apply(next, action, this.#link.me), state);
  }

  get isAuthority(): boolean {
    return this.isReady && this.#present[0] === this.#link.me;
  }

  /** Everyone in the room by the order in which they sat down, and those who are looking at it. */
  setPeople(seats: readonly string[], present: readonly string[]): void {
    this.#seats = seats;
    this.#present = seats.filter((id) => present.includes(id));
    if (this.#present.length === 1 && this.#present[0] === this.#link.me) this.#settle();
    else this.#flush();
  }

  /** After every connection: whatever happened meanwhile was missed. */
  greet(): void {
    this.isReady = false;
    this.#hello();
    this.#later(GREETING_MS, () => this.#settle());
  }

  play(action: A): void {
    if (this.#state === null || this.#shown === null) return;
    this.#pending.push({ id: crypto.randomUUID(), action });
    this.#shown = this.#apply(this.#shown, action, this.#link.me);
    this.#changed();
    this.#flush();
  }

  /** Starts over from a state that does not come from the previous one. */
  replace(state: S): void {
    this.#pending = [];
    this.#commit(state, []);
  }

  receive(event: string, payload: unknown): void {
    if (event === 'state') this.#onState(payload);
    else if (event === 'action') this.#onAction(payload);
    else if (event === 'hello') this.#onHello(payload);
  }

  close(): void {
    for (const timer of this.#timers) clearTimeout(timer);
    this.#timers.clear();
  }

  #apply(state: S, action: A, by: string): S {
    return this.#logic.play(state, action, { now: Date.now(), by });
  }

  #changed(): void {
    this.#link.onchange(this.state, this.#version);
  }

  #later(ms: number, task: () => void): void {
    const timer = setTimeout(() => {
      this.#timers.delete(timer);
      task();
    }, ms);
    this.#timers.add(timer);
  }

  #settle(): void {
    if (this.isReady) return;
    this.isReady = true;
    this.#flush();
    this.#changed();
  }

  #hello(): void {
    const { me: by, round: r } = this.#link;
    this.#link.send('hello', { r, v: this.#version, by });
  }

  #sendState(): void {
    if (this.#state === null) return;
    const { me: by, round: r } = this.#link;
    this.#link.send('state', {
      r, v: this.#version, by, at: Date.now(), acks: this.#acks, s: this.#state,
    });
  }

  #commit(state: S, ids: readonly string[]): void {
    this.#state = state;
    this.#shown = this.#applyMine(state);
    this.#version += 1;
    this.#writer = this.#link.me;
    this.#acks = [...this.#acks, ...ids].slice(-ACKS_MAX);
    this.#sendState();
    this.#changed();
  }

  /** Whoever decides applies their own actions; the rest ask, as many times as needed. */
  #flush(): void {
    if (this.#pending.length === 0 || this.#state === null) return;
    if (this.isAuthority) {
      const mine = this.#pending;
      this.#pending = [];
      const state = this.#shown ?? this.#state;
      this.#commit(state, mine.map(({ id }) => id));
      return;
    }
    const { me: by, round: r } = this.#link;
    for (const { id, action } of this.#pending) this.#link.send('action', { r, id, by, a: action });
    if (this.#isWaiting) return;
    this.#isWaiting = true;
    this.#later(RESEND_MS, () => {
      this.#isWaiting = false;
      this.#flush();
    });
  }

  #onAction(payload: unknown): void {
    const message = actionMessageSchema.safeParse(payload).data;
    if (!message || message.r !== this.#link.round || this.#state === null || !this.isAuthority) return;
    // It was already counted, and the answer got lost.
    if (this.#acks.includes(message.id)) return this.#sendState();
    const action = this.#logic.action.safeParse(message.a);
    if (action.success) this.#commit(this.#apply(this.#state, action.data, message.by), [message.id]);
  }

  #onState(payload: unknown): void {
    const message = stateMessageSchema.safeParse(payload).data;
    if (!message || message.r !== this.#link.round) return;
    const { v, by, at, acks, s } = message;
    if (v < this.#version) {
      if (this.isAuthority) this.#sendState();
      return;
    }
    this.#isAnswered = true;
    // Two people decided at once: the one who sat down first wins, on every phone.
    const isTie = v === this.#version && this.#state !== null;
    if (isTie && this.#seats.indexOf(by) >= this.#seats.indexOf(this.#writer)) return;
    const state = this.#logic.state.safeParse(s);
    if (!state.success) return;
    this.#state = this.#logic.shift?.(state.data, Date.now() - at) ?? state.data;
    this.#version = v;
    this.#writer = by;
    this.#acks = acks;
    this.#pending = this.#pending.filter(({ id }) => !acks.includes(id));
    this.#shown = this.#applyMine(this.#state);
    this.#settle();
    this.#changed();
  }

  #onHello(payload: unknown): void {
    const message = helloMessageSchema.safeParse(payload).data;
    if (!message || message.r !== this.#link.round) return;
    if (message.v > this.#version) return this.#hello();
    if (this.#state === null) return;
    const asked = this.#version;
    // The first one present answers now; the others only if nobody has.
    const turn = Math.max(0, this.#present.filter((id) => id !== message.by).indexOf(this.#link.me));
    if (turn === 0) this.#sendState();
    else {
      this.#isAnswered = false;
      this.#later(turn * TURN_MS, () => {
        if (!this.#isAnswered && this.#version === asked) this.#sendState();
      });
    }
  }
}
