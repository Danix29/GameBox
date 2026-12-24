const HOLD_MS = 400;
const REPEAT_MS = 80;

/**
 * A button that goes on while it is held. `step` returns false when there is nowhere left to go.
 * A tap, or the keyboard, counts once.
 */
export const holdToRepeat = (step: () => unknown) => (button: Element) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Holding already moved it, so letting go must not add one more. */
  let hasRepeated = false;
  const release = () => clearTimeout(timer);
  const repeat = () => {
    if (step() === false) return;
    hasRepeated = true;
    timer = setTimeout(repeat, REPEAT_MS);
  };
  const press = () => {
    release();
    hasRepeated = false;
    timer = setTimeout(repeat, HOLD_MS);
  };
  const click = (event: Event) => {
    // From the keyboard there is no pointer, and `detail` is 0.
    if (!hasRepeated || (event as MouseEvent).detail === 0) step();
    hasRepeated = false;
  };
  const stay = (event: Event) => event.preventDefault();
  const listeners = [
    ['pointerdown', press],
    ['pointerup', release],
    ['pointerleave', release],
    ['pointercancel', release],
    ['contextmenu', stay],
    ['click', click],
  ] as const;
  for (const [type, listener] of listeners) button.addEventListener(type, listener);
  return () => {
    release();
    for (const [type, listener] of listeners) button.removeEventListener(type, listener);
  };
};
