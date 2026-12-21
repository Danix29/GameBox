export const TIEBREAK_MIN = 2;
export const TIEBREAK_MAX = 8;

const TURN = 360;
const FULL_TURNS = 5;
const UINT32 = 2 ** 32;

const randomUint32 = () => crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;

/** Every option has exactly the same chance: values that would favor the first ones are redrawn. */
export function pickIndex(count: number, draw: () => number = randomUint32): number {
  const limit = UINT32 - (UINT32 % count);
  let value = draw();
  while (value >= limit) value = draw();
  return value % count;
}

/**
 * Where the wheel must stop, in degrees and always forwards, for the pointer at the top to end
 * inside that slice. `position` goes from 0 to 1 within the slice.
 */
export function landingRotation(
  from: number,
  index: number,
  count: number,
  position = 0.5,
): number {
  const point = ((index + position) * TURN) / count;
  const remaining = (((-point - from) % TURN) + TURN) % TURN;
  return from + FULL_TURNS * TURN + remaining;
}

export const WHEEL_COLORS = [
  { face: 'var(--red)', ink: '#ffffff' },
  { face: 'var(--yellow)', ink: '#1b1f4b' },
  { face: 'var(--blue)', ink: '#ffffff' },
  { face: 'var(--green)', ink: '#ffffff' },
  { face: 'var(--purple)', ink: '#ffffff' },
] as const;

/** Never the same color side by side, also where the last slice meets the first. */
export function sliceColor(index: number, count: number): (typeof WHEEL_COLORS)[number] {
  const closesOnItself = index === count - 1 && index > 0 && index % WHEEL_COLORS.length === 0;
  return WHEEL_COLORS[closesOnItself ? 2 : index % WHEEL_COLORS.length] ?? WHEEL_COLORS[0];
}

/** Whose turn it is to discard: around the table, as many rounds as it takes. */
export const turnOf = (names: readonly string[], discarded: number): string =>
  names[discarded % names.length] ?? '';

/** Names for everyone at the table, also those who were only counted. */
export const seatNames = (names: readonly string[], players: number): string[] =>
  Array.from({ length: players }, (_, seat) => names[seat] ?? `Jugador ${seat + 1}`);
