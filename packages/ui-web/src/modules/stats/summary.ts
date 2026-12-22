import type { PlayedGame, PlayerRating, PlaySession } from '@gamebox/core';

export interface SessionFilter {
  gameId: string;
  /** Profile of someone who played. */
  personId: string;
  groupId: string;
  mode: '' | 'versus' | 'coop';
}
export const NO_FILTER: SessionFilter = { gameId: '', personId: '', groupId: '', mode: '' };

export const filterSessions = (
  sessions: readonly PlaySession[],
  { gameId, personId, groupId, mode }: SessionFilter,
): PlaySession[] =>
  sessions.filter(
    (session) =>
      (!gameId || session.game_id === gameId) &&
      (!groupId || session.group_id === groupId) &&
      (!mode || session.is_coop === (mode === 'coop')) &&
      (!personId || session.participants.some(({ profile_id }) => profile_id === personId)),
  );

/** Title of each game played, by name. Games I may no longer see have none. */
export function listPlayedGames(sessions: readonly PlaySession[]): PlayedGame[] {
  const games = new Map<string, PlayedGame>();
  for (const { game } of sessions) if (game && !games.has(game.id)) games.set(game.id, game);
  return [...games.values()].sort((a, b) => a.title.localeCompare(b.title, 'es'));
}

/** People with an account or a profile who have played, me first and then by name. */
export function listPlayers(
  sessions: readonly PlaySession[],
  me: { id: string; name: string },
): { id: string; name: string }[] {
  const people = new Map<string, string>();
  for (const { participants } of sessions) {
    for (const { profile_id: id, name } of participants) if (id && id !== me.id) people.set(id, name);
  }
  return [
    me,
    ...[...people]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es')),
  ];
}

export interface GameSummary {
  plays: number;
  avgMinutes: number | null;
  avgFun: number | null;
  avgWeight: number | null;
  ranking: { profileId: string; name: string; elo: number; gamesPlayed: number; wins: number }[];
}

const average = (values: readonly number[]): number | null =>
  values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
const round = (value: number | null, digits = 0): number | null =>
  value === null ? null : Number(value.toFixed(digits));

/** The card of one game: how long it takes, how much people like it and who is best at it. */
export function summarizeGame(
  sessions: readonly PlaySession[],
  ratings: readonly PlayerRating[],
  gameId: string,
): GameSummary {
  const played = sessions.filter((session) => session.game_id === gameId);
  const players = played.flatMap(({ participants }) => participants);
  // Newest first, so the first name seen is the current one.
  const names = new Map<string, string>();
  for (const { profile_id: id, name } of players) if (id && !names.has(id)) names.set(id, name);
  return {
    plays: played.length,
    avgMinutes: round(average(played.flatMap((session) => session.duration_actual_min ?? []))),
    avgFun: round(average(players.flatMap((player) => player.fun_rating ?? [])), 1),
    avgWeight: round(average(players.flatMap((player) => player.perceived_weight ?? [])), 1),
    ranking: ratings
      .filter((rating) => rating.game_id === gameId && rating.games_played > 0)
      .flatMap(({ profile_id, elo, games_played, wins }) => {
        const name = names.get(profile_id);
        return name ? [{ profileId: profile_id, name, elo, gamesPlayed: games_played, wins }] : [];
      })
      .sort((a, b) => b.elo - a.elo || b.gamesPlayed - a.gamesPlayed),
  };
}

export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes}\u00a0min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)}\u00a0h${rest ? ` ${rest}\u00a0min` : ''}`;
}
