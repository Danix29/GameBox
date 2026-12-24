export interface Toast {
  message: string;
  /** Something that can still be done about it, such as undoing. */
  action?: { label: string; run: () => void };
}

const SHORT_MS = 3500;
/** Time to read it, decide and reach the button. */
const WITH_ACTION_MS = 8000;

/** One short notice at a time: the last thing that happened is the one that matters. */
export class Toasts {
  current = $state.raw<Toast | null>(null);
  #timer: ReturnType<typeof setTimeout> | undefined;

  show(message: string, action?: Toast['action']): void {
    this.current = action ? { message, action } : { message };
    this.release();
  }

  dismiss(): void {
    clearTimeout(this.#timer);
    this.current = null;
  }

  /** While someone points at it, it stays. */
  hold(): void {
    clearTimeout(this.#timer);
  }

  release(): void {
    clearTimeout(this.#timer);
    if (!this.current) return;
    this.#timer = setTimeout(() => this.dismiss(), this.current.action ? WITH_ACTION_MS : SHORT_MS);
  }

  act(): void {
    const action = this.current?.action;
    this.dismiss();
    action?.run();
  }
}

export const toasts = new Toasts();
