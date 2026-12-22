import type { TinderVoteKind } from '@gamebox/core';

export interface Drag {
  /** Distance from where the finger went down, in pixels. */
  dx: number;
  dy: number;
  /** Speed when it was lifted, in pixels per millisecond. */
  vx: number;
  vy: number;
}
export type SwipeVote = Exclude<TinderVoteKind, 'veto'>;

/** A quick flick counts as if the card had kept going this long. */
const MOMENTUM_MS = 160;
const SIDE_SHARE = 0.32;
const UP_SHARE = 0.36;
const TILT_DEG = 14;

/** Right is yes, left is no and up is a super-like. Null sends the card back to its place. */
export function swipeVote({ dx, dy, vx, vy }: Drag, width: number): SwipeVote | null {
  const x = dx + vx * MOMENTUM_MS;
  const y = dy + vy * MOMENTUM_MS;
  // A finger that came back changed its mind, however fast it goes.
  if (-y > Math.abs(x)) return dy < 0 && -y > width * UP_SHARE ? 'superlike' : null;
  if (Math.abs(x) < width * SIDE_SHARE || Math.sign(x) !== Math.sign(dx)) return null;
  return x > 0 ? 'yes' : 'no';
}

/** How visible each stamp is, from 0 to 1, before letting go. */
export function stampOpacity(vote: SwipeVote, dx: number, dy: number, width: number): number {
  const isUp = -dy > Math.abs(dx);
  const travel = { yes: isUp ? 0 : dx, no: isUp ? 0 : -dx, superlike: isUp ? -dy : 0 }[vote];
  return Math.min(1, Math.max(0, travel / (width * SIDE_SHARE)));
}

export const dragTransform = (dx: number, dy: number, width: number): string =>
  `translate3d(${dx}px, ${dy}px, 0) rotate(${((dx / width) * TILT_DEG).toFixed(2)}deg)`;

/** Where the card ends once it is voted, well out of its place. */
export function exitTransform(vote: TinderVoteKind, width: number): string {
  switch (vote) {
    case 'yes':
      return dragTransform(width * 1.5, 0, width);
    case 'no':
      return dragTransform(-width * 1.5, 0, width);
    case 'superlike':
      return `translate3d(0, ${-width * 1.8}px, 0) scale(0.9)`;
    case 'veto':
      return `translate3d(0, ${width * 0.4}px, 0) scale(0.4) rotate(8deg)`;
  }
}

const KEYS: Readonly<Record<string, TinderVoteKind>> = {
  ArrowLeft: 'no',
  ArrowRight: 'yes',
  ArrowUp: 'superlike',
  v: 'veto',
  V: 'veto',
};

type KeyPress = Pick<KeyboardEvent, 'key' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey'>;

/** Null for shortcuts of the browser and for a key that is held down. */
export const keyVote = (event: KeyPress): TinderVoteKind | null =>
  event.repeat || event.ctrlKey || event.metaKey || event.altKey ? null : (KEYS[event.key] ?? null);
