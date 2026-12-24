import type * as z from 'zod/mini';
import { readTool, writeToolSoon } from './tool-store.ts';

/** The rules of a tool or a game: pure, so every phone reaches the same state. */
export interface Logic<S, A> {
  state: z.ZodMiniType<S>;
  action: z.ZodMiniType<A>;
  /** `by` is whoever acts, in a room; empty with a single phone. */
  play: (state: S, action: A, context: { now: number; by: string }) => S;
  /** Moves the moments of a state written by a phone whose clock differs. */
  shift?: (state: S, ms: number) => S;
}

/** What is on the table, the same with one phone or with several. */
export interface Board<S, A> {
  readonly state: S;
  play: (action: A) => void;
  replace: (state: S) => void;
}

/** One phone. Every change is kept, so closing the app loses nothing. */
export class LocalBoard<S, A> implements Board<S, A> {
  state: S = $state.raw() as S;
  readonly #key: string;
  readonly #logic: Logic<S, A>;

  constructor(key: string, logic: Logic<S, A>, state: S) {
    this.#key = key;
    this.#logic = logic;
    this.state = state;
  }

  static async open<S, A>(key: string, logic: Logic<S, A>, seed: () => S): Promise<LocalBoard<S, A>> {
    return new LocalBoard(key, logic, (await readTool(key, logic.state)) ?? seed());
  }

  play(action: A): void {
    this.replace(this.#logic.play(this.state, action, { now: Date.now(), by: '' }));
  }

  replace(state: S): void {
    if (state === this.state) return;
    this.state = state;
    writeToolSoon(this.#key, state);
  }
}
