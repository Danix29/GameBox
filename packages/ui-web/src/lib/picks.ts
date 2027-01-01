import type { LibraryEntry } from '@gamebox/core';

const DAY_MS = 86_400_000;

/**
 * A few games to put in front, others each day, so that nobody sees the same one forever. `turn`
 * asks for the next ones. Those without a cover only fill what the rest leave. O(n).
 */
export function picksOf(entries: readonly LibraryEntry[], count: number, now: number, turn = 0): LibraryEntry[] {
  const seen: LibraryEntry[] = [];
  const blind: LibraryEntry[] = [];
  for (const entry of entries) (entry.game.cover_url ? seen : blind).push(entry);
  const from = seen.length === 0 ? 0 : ((Math.floor(now / DAY_MS) + turn) * count) % seen.length;
  return [...seen.slice(from), ...seen.slice(0, from), ...blind].slice(0, count);
}
