import { compareNames, normalizeTitle, type PlayedGame, type PlayerRating, type PlaySession } from '@gamebox/core';

export interface SessionFilter {
  gameId: string;
  /** Profile of someone who played. */
  personId: string;
  groupId: string;
  mode: '' | 'versus' | 'coop';
  /** In the name of the game, in the people or in the notes. */
  text: string;
}
export const NO_FILTER: SessionFilter = { gameId: '', personId: '', groupId: '', mode: '', text: '' };

/** Every letter typed looks at all the matches: their text is prepared once. */
const texts = new WeakMap<PlaySession, string>();

function textOf(session: PlaySession): string {
  const known = texts.get(session);
  if (known !== undefined) return known;
  const { game, participants, notes } = session;
  const text = normalizeTitle([game?.title ?? '', ...participants.map(({ name }) => name), notes ?? ''].join(' '));
  texts.set(session, text);
  return text;
}

export const filterSessions = (
  sessions: readonly PlaySession[],
  { gameId, personId, groupId, mode, text }: SessionFilter,
): PlaySession[] => {
  const words = text.trim() ? normalizeTitle(text).split(' ') : [];
  return sessions.filter(
    (session) =>
      (!gameId || session.game_id === gameId) &&
      (!groupId || session.group_id === groupId) &&
      (!mode || session.is_coop === (mode === 'coop')) &&
      (!personId || session.participants.some(({ profile_id }) => profile_id === personId)) &&
      (words.length === 0 || words.every((word) => textOf(session).includes(word))),
  );
};

const played = (session: PlaySession, personId: string) =>
  session.participants.some(({ profile_id }) => profile_id === personId);

/** Matches of the last months of someone, oldest first, with the empty ones included. */
export function playsByMonth(
  sessions: readonly PlaySession[],
  personId: string,
  now: Date,
  months = 12,
): { month: Date; plays: number }[] {
  const result = Array.from({ length: months }, (_, index) => ({
    month: new Date(now.getFullYear(), now.getMonth() - (months - 1 - index), 1),
    plays: 0,
  }));
  for (const session of sessions) {
    if (!played(session, personId)) continue;
    const at = new Date(session.played_at);
    const age = (now.getFullYear() - at.getFullYear()) * 12 + now.getMonth() - at.getMonth();
    const place = result[months - 1 - age];
    if (place) place.plays += 1;
  }
  return result;
}

/** Who has shared the most matches with someone. */
export function listCompanions(
  sessions: readonly PlaySession[],
  personId: string,
): { id: string; name: string; plays: number }[] {
  const people = new Map<string, { id: string; name: string; plays: number }>();
  for (const session of sessions) {
    if (!played(session, personId)) continue;
    for (const { profile_id: id, name } of session.participants) {
      if (!id || id === personId) continue;
      // They come newest first, so the first name is the current one.
      const known = people.get(id) ?? { id, name, plays: 0 };
      known.plays += 1;
      people.set(id, known);
    }
  }
  return [...people.values()].sort((a, b) => b.plays - a.plays || compareNames(a.name, b.name));
}

/** Consecutive matches of the same month, to put a heading over them. */
export function groupByMonth(sessions: readonly PlaySession[]): { key: string; month: Date; sessions: PlaySession[] }[] {
  const groups: { key: string; month: Date; sessions: PlaySession[] }[] = [];
  for (const session of sessions) {
    const at = new Date(session.played_at);
    const key = `${at.getFullYear()}-${at.getMonth()}`;
    const last = groups.at(-1);
    if (last?.key === key) last.sessions.push(session);
    else groups.push({ key, month: new Date(at.getFullYear(), at.getMonth(), 1), sessions: [session] });
  }
  return groups;
}

/** Title of each game played, by name. Games I may no longer see have none. */
export function listPlayedGames(sessions: readonly PlaySession[]): PlayedGame[] {
  const games = new Map<string, PlayedGame>();
  for (const { game } of sessions) if (game && !games.has(game.id)) games.set(game.id, game);
  return [...games.values()].sort((a, b) => compareNames(a.title, b.title));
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
      .sort((a, b) => compareNames(a.name, b.name)),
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
