import type { PlaySession } from '@gamebox/core';

export interface MatchFacts {
  avgMinutes: number | null;
  /** Whoever has won the most, when it is only one person. */
  champion: { name: string; wins: number } | null;
  /** Best score of a winner: the lowest one in games where fewer points win. */
  record: { name: string; score: number } | null;
}

/** What the matches of one game tell about it. They come newest first. O(players). */
export function matchFacts(sessions: readonly PlaySession[]): MatchFacts {
  let [minutes, timed, balance] = [0, 0, 0];
  const wins = new Map<string, { name: string; wins: number }>();
  const winning: { name: string; score: number }[] = [];
  for (const { duration_actual_min: length, is_coop, participants } of sessions) {
    if (length !== null) [minutes, timed] = [minutes + length, timed + 1];
    if (is_coop || participants.length < 2) continue;
    const scores = participants.flatMap(({ score }) => score ?? []);
    for (const { is_winner, profile_id, name, score } of participants) {
      if (!is_winner) continue;
      const key = profile_id ?? `guest:${name.toLowerCase()}`;
      const known = wins.get(key) ?? { name, wins: 0 };
      wins.set(key, { name: known.name, wins: known.wins + 1 });
      if (score === null || scores.length < 2) continue;
      winning.push({ name, score });
      balance += Math.sign(score * 2 - Math.max(...scores) - Math.min(...scores));
    }
  }
  const [first, second] = [...wins.values()].sort((a, b) => b.wins - a.wins);
  const isBetter = (a: number, b: number) => (balance < 0 ? a < b : a > b);
  return {
    avgMinutes: timed === 0 ? null : Math.round(minutes / timed),
    champion: first && first.wins > (second?.wins ?? 0) ? first : null,
    record: winning.reduce<MatchFacts['record']>((best, one) => (!best || isBetter(one.score, best.score) ? one : best), null),
  };
}
