/** A number from 0 up to, but not including, 1. Callers bring their own, so tests can repeat it. */
export type Random = () => number;

/** From 0 to max - 1. */
export const randomInt = (random: Random, max: number): number => Math.floor(random() * max);

/** Fisher-Yates: every order is equally likely. The original list is not touched. O(n). */
export function shuffle<T>(list: readonly T[], random: Random): T[] {
  const result = [...list];
  for (let last = result.length - 1; last > 0; last -= 1) {
    const other = randomInt(random, last + 1);
    const moved = result[last] as T;
    result[last] = result[other] as T;
    result[other] = moved;
  }
  return result;
}

export const pickOne = <T>(list: readonly T[], random: Random): T | undefined =>
  list[randomInt(random, list.length)];
