import { randomInt, shuffle, type Random } from '../random.ts';

/** Names out of a hat. With `canRepeat` each one goes back in before the next. */
export function drawNames<T>(pool: readonly T[], count: number, canRepeat: boolean, random: Random): T[] {
  if (pool.length === 0 || count < 1) return [];
  if (!canRepeat) return shuffle(pool, random).slice(0, count);
  return Array.from({ length: count }, () => pool[randomInt(random, pool.length)] as T);
}
