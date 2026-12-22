export const ELO_START = 1000;
export const ELO_K_FACTOR = 32;

export interface EloPlayer {
  profileId: string;
  /** Rating before the match. */
  elo: number;
  /** Equal ranks are a draw. Null counts as last, unless they won. */
  rank: number | null;
  isWinner?: boolean;
}

export interface EloChange {
  profileId: string;
  before: number;
  after: number;
  delta: number;
}

const placeOf = ({ rank, isWinner = false }: EloPlayer): number =>
  rank ?? (isWinner ? 1 : Infinity);

const expectedScore = (own: number, rival: number): number =>
  1 / (1 + 10 ** ((rival - own) / 400));

/** Halves go away from zero, as in the database: Math.round() would favor one side. */
const roundHalfAway = (value: number): number => Math.sign(value) * Math.floor(Math.abs(value) + 0.5);

/**
 * Elo for any number of players: every pair is a duel and the sum is shared out among the
 * rivals, so a table of six moves as many points as a table of two. Mirrors
 * private.rate_session(). Nothing changes in a cooperative match, with one player or without a
 * result. O(n²), with at most 30 players.
 */
export function calculateMultiplayerElo(
  participants: readonly EloPlayer[],
  kFactor = ELO_K_FACTOR,
  { isCoop = false }: { isCoop?: boolean } = {},
): EloChange[] {
  const hasResult = participants.some(({ rank, isWinner }) => rank !== null || isWinner);
  if (isCoop || participants.length < 2 || !hasResult) return [];
  return participants.map((player) => {
    const sum = participants
      .filter((rival) => rival !== player)
      .reduce((total, rival) => {
        const [mine, theirs] = [placeOf(player), placeOf(rival)];
        const score = mine === theirs ? 0.5 : mine < theirs ? 1 : 0;
        return total + score - expectedScore(player.elo, rival.elo);
      }, 0);
    // Adding 0 turns -0 into 0.
    const delta = roundHalfAway((kFactor / (participants.length - 1)) * sum) + 0;
    return {
      profileId: player.profileId,
      before: player.elo,
      after: player.elo + delta,
      delta,
    };
  });
}
