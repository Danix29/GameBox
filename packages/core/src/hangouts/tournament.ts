import * as z from 'zod/mini';
import { personRefSchema, type PersonRef } from './expenses.ts';

export const KNOCKOUT_MAX = 64;
export const LEAGUE_MAX = 20;
const SCORE_LIMIT = 9999;
const playerIdSchema = z.string().check(z.regex(/^p\d{1,2}$/));
const scoreSchema = z.nullable(z.int().check(z.gte(0), z.lte(SCORE_LIMIT)));

export const tournamentMatchSchema = z.object({
  id: z.string().check(z.regex(/^r\d{1,2}m\d{1,2}$/)),
  round: z.int().check(z.gte(1), z.lte(40)),
  /** Null: still to be known, or a bye in the first round of a knockout. */
  home: z.nullable(playerIdSchema),
  away: z.nullable(playerIdSchema),
  home_score: scoreSchema,
  away_score: scoreSchema,
  winner: z.nullable(playerIdSchema),
});
/** What is stored in bracket_json. */
export const bracketSchema = z.object({
  format: z.enum(['knockout', 'league']),
  players: z.array(z.extend(personRefSchema, { id: playerIdSchema })).check(z.minLength(2), z.maxLength(KNOCKOUT_MAX)),
  matches: z.array(tournamentMatchSchema).check(z.minLength(1), z.maxLength((LEAGUE_MAX * (LEAGUE_MAX - 1)) / 2)),
});
export type Bracket = z.infer<typeof bracketSchema>;
export type TournamentMatch = z.infer<typeof tournamentMatchSchema>;
export type TournamentPlayer = Bracket['players'][number];

export const tournamentSchema = z.object({
  id: z.uuid(),
  title: z.string().check(z.trim(), z.minLength(1), z.maxLength(80)),
  bracket: bracketSchema,
});
export type Tournament = z.infer<typeof tournamentSchema>;

const numbered = (people: readonly PersonRef[]): TournamentPlayer[] =>
  people.map(({ profile_id, name }, index) => ({ id: `p${index + 1}`, profile_id, name }));

/** 1-8, 4-5, 2-7, 3-6: the best two can only meet in the final, and byes go to the best. */
function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const total = order.length * 2 + 1;
    order = order.flatMap((seed) => [seed, total - seed]);
  }
  return order;
}

const emptyMatch = (round: number, position: number): TournamentMatch => ({
  id: `r${round}m${position}`,
  round,
  home: null,
  away: null,
  home_score: null,
  away_score: null,
  winner: null,
});

/** Single elimination for any number from 2 to 64, in the order of the list. Null outside it. */
export function createKnockout(people: readonly PersonRef[]): Bracket | null {
  if (people.length < 2 || people.length > KNOCKOUT_MAX) return null;
  const players = numbered(people);
  const size = 2 ** Math.ceil(Math.log2(players.length));
  const seeds = seedOrder(size).map((seed) => players[seed - 1]?.id ?? null);
  const matches: TournamentMatch[] = [];
  for (let round = 1, count = size / 2; count >= 1; round += 1, count /= 2) {
    for (let position = 1; position <= count; position += 1) matches.push(emptyMatch(round, position));
  }
  const bracket: Bracket = { format: 'knockout', players, matches };
  for (let index = 0; index < size / 2; index += 1) {
    const match = matches[index] as TournamentMatch;
    [match.home, match.away] = seeds.slice(index * 2, index * 2 + 2) as [string | null, string | null];
    // The better seed always comes first, and there are never more byes than matches.
    if (match.away === null) match.winner = match.home;
  }
  return advance(bracket);
}

/** Fills each round with the winners of the previous one. What no longer fits is erased. */
function advance(bracket: Bracket): Bracket {
  const matches = new Map(bracket.matches.map((match) => [match.id, { ...match }]));
  for (const match of matches.values()) {
    if (match.round === 1) continue;
    const position = Number(match.id.split('m')[1]);
    const before = (place: number) => matches.get(`r${match.round - 1}m${place}`)?.winner ?? null;
    const [home, away] = [before(position * 2 - 1), before(position * 2)];
    if (home === match.home && away === match.away) continue;
    Object.assign(match, { home, away, home_score: null, away_score: null, winner: null });
  }
  return { ...bracket, matches: [...matches.values()] };
}

/** Circle method: everyone meets everyone once, and nobody plays twice in a round. */
export function createLeague(people: readonly PersonRef[]): Bracket | null {
  if (people.length < 2 || people.length > LEAGUE_MAX) return null;
  const players = numbered(people);
  // With an odd number, whoever is paired with nobody rests.
  let circle: (string | null)[] = players.map(({ id }) => id);
  if (circle.length % 2 === 1) circle.push(null);
  const matches: TournamentMatch[] = [];
  for (let round = 1; round < circle.length; round += 1) {
    let position = 1;
    for (let index = 0; index < circle.length / 2; index += 1) {
      const pair = [circle[index] ?? null, circle[circle.length - 1 - index] ?? null] as const;
      if (pair[0] === null || pair[1] === null) continue;
      // The fixed player would otherwise always be at home.
      const [home, away] = round % 2 === 0 ? [pair[1], pair[0]] : pair;
      matches.push({ ...emptyMatch(round, position), home, away });
      position += 1;
    }
    const [first = null, ...others] = circle;
    circle = [first, ...others.slice(-1), ...others.slice(0, -1)];
  }
  return { format: 'league', players, matches };
}

/**
 * Writes a result down. In a knockout someone has to win, so with a tie nothing changes unless
 * `winner` says who went through. Null scores erase the result.
 */
export function recordResult(
  bracket: Bracket,
  matchId: string,
  homeScore: number | null,
  awayScore: number | null,
  winner: string | null = null,
): Bracket {
  const match = bracket.matches.find(({ id }) => id === matchId);
  if (!match || match.home === null || match.away === null) return bracket;
  const isErased = homeScore === null || awayScore === null;
  let result = isErased || homeScore === awayScore ? null : homeScore > awayScore ? match.home : match.away;
  if (bracket.format === 'knockout' && !isErased && result === null) {
    if (winner !== match.home && winner !== match.away) return bracket;
    result = winner;
  }
  const next: Bracket = {
    ...bracket,
    matches: bracket.matches.map((other) =>
      other === match
        ? {
            ...match,
            home_score: isErased ? null : homeScore,
            away_score: isErased ? null : awayScore,
            winner: result,
          }
        : other,
    ),
  };
  return bracket.format === 'knockout' ? advance(next) : next;
}

export interface LeagueRow {
  player: TournamentPlayer;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  scored: number;
  conceded: number;
  points: number;
}

/** Points, then difference, then scored, then the match between both, then the original order. */
export function rankLeague({ players, matches }: Bracket): LeagueRow[] {
  const rows = new Map(
    players.map((player) => [
      player.id,
      { player, played: 0, won: 0, drawn: 0, lost: 0, scored: 0, conceded: 0, points: 0 },
    ]),
  );
  const beaten = new Set<string>();
  const add = (id: string | null, scored: number, conceded: number) => {
    const row = id === null ? undefined : rows.get(id);
    if (!row) return;
    row.played += 1;
    row.scored += scored;
    row.conceded += conceded;
    if (scored > conceded) row.won += 1;
    else if (scored === conceded) row.drawn += 1;
    else row.lost += 1;
    row.points = row.won * 3 + row.drawn;
  };
  for (const { home, away, home_score, away_score, winner } of matches) {
    if (home_score === null || away_score === null) continue;
    add(home, home_score, away_score);
    add(away, away_score, home_score);
    if (winner !== null) beaten.add(`${winner}>${winner === home ? away : home}`);
  }
  const duel = (a: LeagueRow, b: LeagueRow) =>
    Number(beaten.has(`${b.player.id}>${a.player.id}`)) - Number(beaten.has(`${a.player.id}>${b.player.id}`));
  return [...rows.values()].sort(
    (a, b) =>
      b.points - a.points ||
      b.scored - b.conceded - (a.scored - a.conceded) ||
      b.scored - a.scored ||
      duel(a, b),
  );
}

/** Null until the last match is played. */
export function championOf(bracket: Bracket): TournamentPlayer | null {
  if (bracket.format === 'league') {
    const isOver = bracket.matches.every(({ home_score }) => home_score !== null);
    return isOver ? (rankLeague(bracket) as [LeagueRow])[0].player : null;
  }
  const winner = bracket.matches.at(-1)?.winner;
  return bracket.players.find(({ id }) => id === winner) ?? null;
}
