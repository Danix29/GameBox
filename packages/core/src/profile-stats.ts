import type { PlayerRating } from './activity.ts';
import type { LibraryItem } from './catalog.ts';
import type { PlaySession, SessionPlayer } from './play-sessions.ts';

const TOP_GAMES = 5;

export interface FunGame {
  gameId: string;
  /** Average of what this person said, from 1 to 5. */
  fun: number;
  plays: number;
}

export interface FamilyStats {
  totalPlays: number;
  /** Only matches with a known duration add up. */
  minutes: number;
  uniqueGames: number;
  /** From 0 to 100. Null without matches. */
  coopPercent: number | null;
  /** How many of the latest matches in a row were with a game new to this person. */
  noveltyStreak: number;
  topByFun: FunGame[];
  /** Games on the shelf that have never been played, those marked as pending first. */
  toRescue: string[];
}

export interface GameRating {
  gameId: string;
  elo: number;
  gamesPlayed: number;
  winPercent: number;
  bestStreak: number;
  /** Rating after each match, oldest first. */
  trend: { playedAt: string; elo: number }[];
}

export interface CompetitiveStats {
  gamesPlayed: number;
  wins: number;
  winPercent: number | null;
  /** Consecutive wins, whatever the game. */
  bestStreak: number;
  currentStreak: number;
  byGame: GameRating[];
}

export interface ProfileStats {
  family: FamilyStats;
  competitive: CompetitiveStats;
}

type ShelfItem = Pick<LibraryItem, 'game_id' | 'owner_user_id' | 'status' | 'deleted_at'>;

const percent = (part: number, whole: number): number | null =>
  whole === 0 ? null : Math.round((100 * part) / whole);

/** A match with the seat of the person it is about. */
export interface Played {
  session: PlaySession;
  me: SessionPlayer;
  /** Read once: the order asks for it many times. */
  at: number;
}

const compareIds = (a: string, b: string): number => (a < b ? -1 : Number(a > b));

const byDate = (a: Played, b: Played): number => a.at - b.at || compareIds(a.session.id, b.session.id);

/** Oldest first. */
export function listMyMatches(sessions: Iterable<PlaySession>, profileId: string): Played[] {
  const played: Played[] = [];
  for (const session of sessions) {
    const me = session.participants.find(({ profile_id }) => profile_id === profileId);
    if (me) played.push({ session, me, at: Date.parse(session.played_at) });
  }
  return played.sort(byDate);
}

function countNoveltyStreak(played: readonly Played[]): number {
  const known = new Set<string>();
  let streak = 0;
  for (const { session } of played) {
    streak = known.has(session.game_id) ? 0 : streak + 1;
    known.add(session.game_id);
  }
  return streak;
}

function rankByFun(played: readonly Played[]): FunGame[] {
  const games = new Map<string, { sum: number; rated: number; plays: number }>();
  for (const { session, me } of played) {
    const entry = games.get(session.game_id) ?? { sum: 0, rated: 0, plays: 0 };
    entry.plays += 1;
    if (me.fun_rating !== null) {
      entry.sum += me.fun_rating;
      entry.rated += 1;
    }
    games.set(session.game_id, entry);
  }
  return [...games]
    .filter(([, { rated }]) => rated > 0)
    .map(([gameId, { sum, rated, plays }]) => ({
      gameId,
      fun: Math.round((10 * sum) / rated) / 10,
      plays,
    }))
    .sort((a, b) => b.fun - a.fun || b.plays - a.plays || compareIds(a.gameId, b.gameId))
    .slice(0, TOP_GAMES);
}

const NOT_ON_THE_SHELF: ReadonlySet<string> = new Set(['wishlist', 'sold_lost', 'lent_out']);

function listGamesToRescue(
  library: Iterable<ShelfItem>,
  profileId: string,
  playedIds: ReadonlySet<string>,
): string[] {
  const pending = new Set<string>();
  const rest = new Set<string>();
  for (const { game_id, owner_user_id, status, deleted_at } of library) {
    if (owner_user_id !== profileId || deleted_at !== null || playedIds.has(game_id)) continue;
    if (status === 'backlog') pending.add(game_id);
    // `completed` and `playing` say that it has been played, even without a match written down.
    else if (!NOT_ON_THE_SHELF.has(status) && status !== 'completed' && status !== 'playing') {
      rest.add(game_id);
    }
  }
  return [...new Set([...pending, ...rest])];
}

function findStreaks(versus: readonly Played[]): { best: number; current: number } {
  let best = 0;
  let current = 0;
  for (const { me } of versus) {
    current = me.is_winner ? current + 1 : 0;
    best = Math.max(best, current);
  }
  return { best, current };
}

function listGameRatings(
  ratings: Iterable<PlayerRating>,
  versus: readonly Played[],
  profileId: string,
): GameRating[] {
  const trends = new Map<string, GameRating['trend']>();
  for (const { session, me } of versus) {
    if (me.elo_after === null) continue;
    const trend = trends.get(session.game_id) ?? [];
    trend.push({ playedAt: session.played_at, elo: me.elo_after });
    trends.set(session.game_id, trend);
  }
  return [...ratings]
    .filter(({ profile_id, games_played }) => profile_id === profileId && games_played > 0)
    .map((rating) => ({
      gameId: rating.game_id,
      elo: rating.elo,
      gamesPlayed: rating.games_played,
      winPercent: Math.round((100 * rating.wins) / rating.games_played),
      bestStreak: rating.best_win_streak,
      trend: trends.get(rating.game_id) ?? [],
    }))
    .sort((a, b) => b.elo - a.elo || b.gamesPlayed - a.gamesPlayed);
}

export function computeFamilyStats(
  played: readonly Played[],
  library: Iterable<ShelfItem>,
  profileId: string,
): FamilyStats {
  const gameIds = new Set(played.map(({ session }) => session.game_id));
  return {
    totalPlays: played.length,
    minutes: played.reduce((sum, { session }) => sum + (session.duration_actual_min ?? 0), 0),
    uniqueGames: gameIds.size,
    coopPercent: percent(played.filter(({ session }) => session.is_coop).length, played.length),
    noveltyStreak: countNoveltyStreak(played),
    topByFun: rankByFun(played),
    toRescue: listGamesToRescue(library, profileId, gameIds),
  };
}

export function computeCompetitiveStats(
  played: readonly Played[],
  ratings: Iterable<PlayerRating>,
  profileId: string,
): CompetitiveStats {
  const versus = played.filter(
    ({ session }) => !session.is_coop && session.participants.length > 1,
  );
  const wins = versus.filter(({ me }) => me.is_winner).length;
  const streaks = findStreaks(versus);
  return {
    gamesPlayed: versus.length,
    wins,
    winPercent: percent(wins, versus.length),
    bestStreak: streaks.best,
    currentStreak: streaks.current,
    byGame: listGameRatings(ratings, versus, profileId),
  };
}

/** Both views of what a person has played. O(n log n) on the matches. */
export function computeProfileStats(
  sessions: Iterable<PlaySession>,
  ratings: Iterable<PlayerRating>,
  library: Iterable<ShelfItem>,
  profileId: string,
): ProfileStats {
  const played = listMyMatches(sessions, profileId);
  return {
    family: computeFamilyStats(played, library, profileId),
    competitive: computeCompetitiveStats(played, ratings, profileId),
  };
}
