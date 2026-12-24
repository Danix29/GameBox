let query: MediaQueryList | undefined;
/** Asked in the middle of gestures, so the browser only works it out when it changes. */
export const isReduced = (): boolean => (query ??= matchMedia('(prefers-reduced-motion: reduce)')).matches;

export interface Point {
  x: number;
  y: number;
}
export interface Spring {
  stiffness: number;
  damping: number;
}
export interface Motion {
  /** Freezes it and says where it was, so that a finger can catch it halfway. */
  stop: () => Point;
}

/** Smooth and without any bounce. */
export const CALM: Spring = { stiffness: 380, damping: 39 };

const STEP_S = 1 / 120;
const LONGEST_S = 1.6;

/** Distance left at `t` seconds, for a spring of mass 1 that starts at `from` with speed `v` (px/s). */
export function springAt(t: number, from: number, v: number, { stiffness, damping }: Spring): number {
  const w = Math.sqrt(stiffness);
  const z = damping / (2 * w);
  if (z >= 1) return Math.exp(-w * t) * (from + (v + w * from) * t);
  const wd = w * Math.sqrt(1 - z * z);
  return Math.exp(-z * w * t) * (from * Math.cos(wd * t) + ((v + z * w * from) / wd) * Math.sin(wd * t));
}

/**
 * Brings the element back from `from` to its place. The path is worked out beforehand and handed
 * to the compositor, so it runs at the speed of the screen even if the page is busy.
 */
export function springHome(
  element: HTMLElement,
  from: Point,
  velocity: Point,
  spring: Spring,
  transform: (point: Point) => string,
): Motion {
  const at = (t: number): Point => ({
    x: springAt(t, from.x, velocity.x, spring),
    y: springAt(t, from.y, velocity.y, spring),
  });
  element.style.transform = transform({ x: 0, y: 0 });
  if (isReduced()) return { stop: () => ({ x: 0, y: 0 }) };
  const frames = [transform(from)];
  for (let t = STEP_S, calm = 0; t < LONGEST_S && calm < 6; t += STEP_S) {
    const point = at(t);
    calm = Math.hypot(point.x, point.y) < 0.25 ? calm + 1 : 0;
    frames.push(transform(point));
  }
  frames.push(transform({ x: 0, y: 0 }));
  const animation = element.animate({ transform: frames }, { duration: (frames.length - 1) * STEP_S * 1000 });
  return {
    stop: () => {
      const isRunning = animation.playState === 'running';
      const point = at(Number(animation.currentTime ?? 0) / 1000);
      animation.cancel();
      return isRunning ? point : { x: 0, y: 0 };
    },
  };
}

/** Smoothed, because the last event before lifting the finger is often a tiny one. In px/s. */
export class Tracker {
  #x: number;
  #y: number;
  #time: number;
  velocity: Point = { x: 0, y: 0 };

  constructor({ clientX, clientY, timeStamp }: PointerEvent) {
    this.#x = clientX;
    this.#y = clientY;
    this.#time = timeStamp;
  }

  add({ clientX, clientY, timeStamp }: PointerEvent): void {
    const elapsed = Math.max(1, timeStamp - this.#time) / 1000;
    this.velocity = {
      x: this.velocity.x * 0.4 + ((clientX - this.#x) / elapsed) * 0.6,
      y: this.velocity.y * 0.4 + ((clientY - this.#y) / elapsed) * 0.6,
    };
    this.#x = clientX;
    this.#y = clientY;
    this.#time = timeStamp;
  }

  /** A finger that stopped before lifting has no momentum left. */
  release({ timeStamp }: PointerEvent): Point {
    return timeStamp - this.#time > 80 ? { x: 0, y: 0 } : this.velocity;
  }
}
