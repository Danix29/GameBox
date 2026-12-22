/** Time without anyone moving in or out before choosing. */
export const HOLD_MS = 2200;
export const FINGERS_MIN = 2;

export interface Finger {
  id: number;
  /** Position in the list of colors: free ones are reused. */
  color: number;
}

/** The fingers on the screen and when to choose one. It knows nothing about the DOM. */
export class FingerPicker {
  fingers: readonly Finger[] = [];
  winnerId: number | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  readonly #pick: (count: number) => number;
  readonly #onchange: () => void;

  constructor(pick: (count: number) => number, onchange: () => void) {
    this.#pick = pick;
    this.#onchange = onchange;
  }

  down(id: number): void {
    // With the result on the screen, a new finger starts again.
    if (this.winnerId !== null) [this.winnerId, this.fingers] = [null, []];
    if (this.fingers.some((finger) => finger.id === id)) return;
    let color = 0;
    while (this.fingers.some((finger) => finger.color === color)) color += 1;
    this.fingers = [...this.fingers, { id, color }];
    this.#wait();
  }

  up(id: number): void {
    // The winner stays on the screen after lifting the hand.
    if (this.winnerId !== null) return;
    this.fingers = this.fingers.filter((finger) => finger.id !== id);
    this.#wait();
  }

  close(): void {
    clearTimeout(this.#timer);
  }

  #wait(): void {
    clearTimeout(this.#timer);
    if (this.fingers.length >= FINGERS_MIN) {
      this.#timer = setTimeout(() => {
        this.winnerId = this.fingers[this.#pick(this.fingers.length)]?.id ?? null;
        this.#onchange();
      }, HOLD_MS);
    }
    this.#onchange();
  }
}
