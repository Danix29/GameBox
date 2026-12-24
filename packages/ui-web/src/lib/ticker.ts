/** Shorter would only be noise from the clock of the device. */
const SHORTEST_MS = 16;

/** Time until what is left shows another figure, when it is shown in steps of `stepMs`. */
export const untilNextStep = (leftMs: number, stepMs: number): number => leftMs % stepMs || stepMs;

export interface Beat {
  /** Until something on the screen changes. */
  next: number;
  /** Until something has to happen even with the screen off, like an alarm. */
  end: number;
}

/**
 * Runs `step` now and then only when it is due, instead of many times a second. With the screen
 * off it sleeps until the end. `step` returns null when there is nothing left to wait for.
 */
export function follow(step: () => Beat | null): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    clearTimeout(timer);
    const beat = step();
    if (!beat) return;
    timer = setTimeout(run, Math.max(SHORTEST_MS, document.hidden ? beat.end : Math.min(beat.next, beat.end)));
  };
  document.addEventListener('visibilitychange', run);
  run();
  return () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', run);
  };
}
